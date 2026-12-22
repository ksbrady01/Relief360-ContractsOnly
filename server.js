// Relief360 — Production Server with SQLite API
const http = require('http');
const fs = require('fs');
const path = require('path');
const db = require('./db');

const PORT = process.env.PORT || 5000;
const DIR = __dirname;
const MIME = {'.html':'text/html; charset=utf-8','.css':'text/css','.js':'application/javascript','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.ico':'image/x-icon','.woff2':'font/woff2'};

function parseBody(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => { try { resolve(JSON.parse(body)); } catch { resolve({}); } });
  });
}

function json(res, data, status = 200) {
  res.writeHead(status, {'Content-Type':'application/json','Access-Control-Allow-Origin':'*'});
  res.end(JSON.stringify(data));
}

function audit(type, id, action, changes, userName) {
  db.prepare('INSERT INTO audit_log (entity_type, entity_id, action, changes, user_name) VALUES (?,?,?,?,?)').run(type, id, action, JSON.stringify(changes), userName || 'System');
}

const server = http.createServer(async (req, res) => {
  // CORS
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET,POST,PUT,DELETE,PATCH','Access-Control-Allow-Headers':'Content-Type'});
    return res.end();
  }

  const url = new URL(req.url, `http://${req.headers.host}`);
  const p = url.pathname;
  const method = req.method;

  // ═══ API ROUTES ═══
  if (p.startsWith('/api/')) {

    // Health
    if (p === '/api/health') return json(res, {status:'ok',app:'Relief360',uptime:process.uptime(),db:'connected',tables:db.prepare("SELECT COUNT(*) as c FROM sqlite_master WHERE type='table'").get().c});

    // ── AUTHENTICATION ──
    if (p === '/api/auth/login' && method === 'POST') {
      const b = await parseBody(req);
      if (!b.username || !b.password) return json(res, {error:'Username and password required'}, 400);
      const user = db.prepare('SELECT * FROM users WHERE username=? AND password=? AND active=1').get(b.username, b.password);
      if (!user) return json(res, {error:'Invalid username or password'}, 401);
      db.prepare('UPDATE users SET last_login=CURRENT_TIMESTAMP WHERE id=?').run(user.id);
      audit('user', String(user.id), 'login', {username: user.username});
      return json(res, {success:true, user:{id:user.id, username:user.username, full_name:user.full_name, role:user.role, org_id:user.org_id, email:user.email, initials:user.avatar_initials}});
    }
    if (p === '/api/auth/users' && method === 'GET') {
      return json(res, db.prepare('SELECT id,username,full_name,role,org_id,email,avatar_initials,last_login,active FROM users ORDER BY full_name').all());
    }
    if (p === '/api/auth/users' && method === 'POST') {
      const b = await parseBody(req);
      try {
        db.prepare('INSERT INTO users (username,password,full_name,role,org_id,email,avatar_initials) VALUES (?,?,?,?,?,?,?)').run(b.username,b.password||'pass123',b.full_name,b.role||'User',b.org_id||'o1',b.email||'',b.initials||b.full_name?.split(' ').map(w=>w[0]).join('')||'');
        return json(res, {success:true}, 201);
      } catch(e) { return json(res, {error:e.message}, 400); }
    }

    // ── PROFILE UPDATE ──
    if (p === '/api/auth/profile' && method === 'PATCH') {
      const b = await parseBody(req);
      if (b.id) {
        if (b.full_name) db.prepare('UPDATE users SET full_name=? WHERE id=?').run(b.full_name, b.id);
        if (b.email) db.prepare('UPDATE users SET email=? WHERE id=?').run(b.email, b.id);
        if (b.role) db.prepare('UPDATE users SET role=? WHERE id=?').run(b.role, b.id);
        if (b.full_name) db.prepare('UPDATE users SET avatar_initials=? WHERE id=?').run(b.full_name.split(' ').map(w=>w[0]).join(''), b.id);
        audit('user', String(b.id), 'profile_updated', b, b.full_name);
        return json(res, {success: true});
      }
      return json(res, {error: 'User ID required'}, 400);
    }

    // ── ORGANIZATIONS ──
    if (p === '/api/organizations' && method === 'GET') {
      return json(res, db.prepare('SELECT * FROM organizations ORDER BY name').all());
    }

    // ── OPPORTUNITIES ──
    if (p === '/api/opportunities' && method === 'GET') {
      return json(res, db.prepare('SELECT * FROM opportunities ORDER BY created_at DESC').all());
    }
    if (p === '/api/opportunities' && method === 'POST') {
      const b = await parseBody(req);
      const id = b.id || `OP-${Date.now() % 100000}`;
      db.prepare('INSERT INTO opportunities (id,title,agency,service_type,value,stage,owner_initials,owner_name,org_id,readiness,risk,due_date,naics,solicitation,notes) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,b.title,b.agency,b.service_type,b.value||0,b.stage||'Qualification',b.owner_initials,b.owner_name,b.org_id,b.readiness||0,b.risk||'Medium',b.due_date,b.naics,b.solicitation,b.notes);
      audit('opportunity',id,'created',b);
      return json(res, {id,...b}, 201);
    }
    const oppMatch = p.match(/^\/api\/opportunities\/(.+)$/);
    if (oppMatch && method === 'PUT') {
      const b = await parseBody(req);
      const id = oppMatch[1];
      const sets = Object.keys(b).filter(k=>k!=='id').map(k=>`${k.replace(/([A-Z])/g,'_$1').toLowerCase()}=?`);
      if (sets.length) {
        db.prepare(`UPDATE opportunities SET ${sets.join(',')}, updated_at=CURRENT_TIMESTAMP WHERE id=?`).run(...Object.values(b).filter((_,i)=>Object.keys(b)[i]!=='id'), id);
        audit('opportunity',id,'updated',b);
      }
      return json(res, db.prepare('SELECT * FROM opportunities WHERE id=?').get(id));
    }
    if (oppMatch && method === 'PATCH') {
      const b = await parseBody(req); const id = oppMatch[1];
      // Simple field updates
      Object.entries(b).forEach(([k,v]) => {
        const col = k === 'stage' ? 'stage' : k === 'readiness' ? 'readiness' : k === 'risk' ? 'risk' : k === 'value' ? 'value' : k === 'notes' ? 'notes' : k === 'owner_initials' ? 'owner_initials' : k === 'owner_name' ? 'owner_name' : null;
        if (col) db.prepare(`UPDATE opportunities SET ${col}=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`).run(v, id);
      });
      audit('opportunity',id,'patched',b);
      return json(res, db.prepare('SELECT * FROM opportunities WHERE id=?').get(id));
    }
    if (oppMatch && method === 'DELETE') {
      const id = oppMatch[1];
      db.prepare('DELETE FROM opportunities WHERE id=?').run(id);
      audit('opportunity',id,'deleted',{});
      return json(res, {deleted:true});
    }

    // ── CONTRACTS ──
    if (p === '/api/contracts' && method === 'GET') {
      return json(res, db.prepare('SELECT * FROM contracts ORDER BY created_at DESC').all());
    }
    if (p === '/api/contracts' && method === 'POST') {
      const b = await parseBody(req);
      const id = b.id || `FA-00${300+Math.floor(Math.random()*700)}`;
      db.prepare('INSERT INTO contracts (id,title,customer,org_id,owner_initials,owner_name,contract_type,start_date,end_date,ceiling,funded,status,customer_contract_num) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,b.title,b.customer,b.org_id,b.owner_initials,b.owner_name,b.contract_type||'Government',b.start_date,b.end_date,b.ceiling||0,b.funded||0,b.status||'Draft',b.customer_contract_num||'');
      audit('contract',id,'created',b);
      return json(res, {id,...b}, 201);
    }
    const conMatch = p.match(/^\/api\/contracts\/(.+)$/);
    if (conMatch && method === 'PATCH') {
      const b = await parseBody(req); const id = conMatch[1];
      Object.entries(b).forEach(([k,v]) => {
        const col = {status:'status',funded:'funded',ceiling:'ceiling',end_date:'end_date',start_date:'start_date',title:'title',customer:'customer',owner_initials:'owner_initials',owner_name:'owner_name',customer_contract_num:'customer_contract_num',contract_type:'contract_type',custNum:'customer_contract_num'}[k];
        if (col) db.prepare(`UPDATE contracts SET ${col}=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`).run(v, id);
      });
      audit('contract',id,'patched',b);
      return json(res, db.prepare('SELECT * FROM contracts WHERE id=?').get(id));
    }

    // ── MODIFICATIONS ──
    if (p === '/api/modifications' && method === 'GET') {
      return json(res, db.prepare('SELECT * FROM modifications ORDER BY mod_date DESC').all());
    }
    const modByContract = p.match(/^\/api\/contracts\/(.+)\/modifications$/);
    if (modByContract && method === 'GET') {
      return json(res, db.prepare('SELECT * FROM modifications WHERE contract_id=? ORDER BY mod_date').all(modByContract[1]));
    }
    if (p === '/api/modifications' && method === 'POST') {
      const b = await parseBody(req);
      const id = b.id || `MOD-${Date.now() % 10000}`;
      db.prepare('INSERT INTO modifications (id,contract_id,title,description,status,mod_date,changes) VALUES (?,?,?,?,?,?,?)').run(id,b.contract_id,b.title,b.description,b.status||'Proposed',b.mod_date,JSON.stringify(b.changes||[]));
      audit('modification',id,'created',b);
      return json(res, {id,...b}, 201);
    }
    const modMatch = p.match(/^\/api\/modifications\/(.+)$/);
    if (modMatch && method === 'PATCH') {
      const b = await parseBody(req); const id = modMatch[1];
      if (b.status) db.prepare('UPDATE modifications SET status=? WHERE id=?').run(b.status, id);
      if (b.changes) db.prepare('UPDATE modifications SET changes=? WHERE id=?').run(JSON.stringify(b.changes), id);
      audit('modification',id,'patched',b);
      return json(res, db.prepare('SELECT * FROM modifications WHERE id=?').get(id));
    }

    // ── TASKS ──
    if (p === '/api/tasks' && method === 'GET') {
      return json(res, db.prepare('SELECT * FROM tasks ORDER BY created_at DESC').all());
    }
    if (p === '/api/tasks' && method === 'POST') {
      const b = await parseBody(req);
      const id = b.id || `TSK-${Date.now() % 10000}`;
      db.prepare('INSERT INTO tasks (id,title,description,priority,status,category,owner_initials,owner_name,org_id,due_date,related_ref,related_type) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(id,b.title,b.description,b.priority||'Medium',b.status||'To Do',b.category||'Administrative',b.owner_initials,b.owner_name,b.org_id,b.due_date,b.related_ref,b.related_type);
      audit('task',id,'created',b);
      return json(res, {id,...b}, 201);
    }
    const taskMatch = p.match(/^\/api\/tasks\/(.+)$/);
    if (taskMatch && method === 'PATCH') {
      const b = await parseBody(req); const id = taskMatch[1];
      Object.entries(b).forEach(([k,v]) => {
        const col = {status:'status',priority:'priority',title:'title',description:'description',due_date:'due_date',category:'category',owner_initials:'owner_initials',owner_name:'owner_name'}[k];
        if (col) db.prepare(`UPDATE tasks SET ${col}=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`).run(v, id);
      });
      audit('task',id,'patched',b);
      return json(res, db.prepare('SELECT * FROM tasks WHERE id=?').get(id));
    }
    if (taskMatch && method === 'DELETE') {
      db.prepare('DELETE FROM tasks WHERE id=?').run(taskMatch[1]);
      return json(res, {deleted:true});
    }

    // ── DOCUMENTS ──
    if (p === '/api/documents' && method === 'GET') {
      return json(res, db.prepare('SELECT * FROM documents ORDER BY uploaded_at DESC').all());
    }
    if (p === '/api/documents' && method === 'POST') {
      const b = await parseBody(req);
      const id = 'DOC-' + String(Date.now()).slice(-6);
      const now = new Date().toISOString().split('T')[0];
      db.prepare('INSERT INTO documents (id, name, doc_type, category, size, owner_initials, owner_name, org_id, related_ref, uploaded_at, version, status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(id, b.title||'Untitled', b.type||'Contract', 'Active', b.file_size||'0 KB', 'KB', 'Kim Brady', b.org_id||'o1', b.ref||null, now, '1.0', 'Draft');
      audit('document',id,'created',b);
      return json(res, {id, success:true}, 201);
    }
    if (p === '/api/documents/upload' && method === 'POST') {
      // Handle multipart file upload
      const uploadsDir = path.join(DIR, 'uploads');
      if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, {recursive:true});
      const chunks = [];
      await new Promise(r => { req.on('data', c => chunks.push(c)); req.on('end', r); });
      const buf = Buffer.concat(chunks);
      const ct = req.headers['content-type'] || '';
      const bm = ct.match(/boundary=(.+)/);
      if (!bm) return json(res, {error:'No boundary'}, 400);
      const boundary = '--' + bm[1];
      const parts = buf.toString('binary').split(boundary).filter(p => p.includes('Content-Disposition'));
      let fileName='', fileData=null, fields={};
      for (const part of parts) {
        const hEnd = part.indexOf('\r\n\r\n');
        if (hEnd < 0) continue;
        const headers = part.slice(0, hEnd);
        const body = part.slice(hEnd + 4).replace(/\r\n--$/, '').replace(/\r\n$/, '');
        const nameMatch = headers.match(/name="([^"]+)"/);
        const fnMatch = headers.match(/filename="([^"]+)"/);
        if (fnMatch) {
          fileName = fnMatch[1];
          fileData = Buffer.from(body, 'binary');
        } else if (nameMatch) {
          fields[nameMatch[1]] = body.trim();
        }
      }
      if (fileData && fileName) {
        const safeName = Date.now() + '-' + fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
        fs.writeFileSync(path.join(uploadsDir, safeName), fileData);
        const id = 'DOC-' + String(Date.now()).slice(-6);
        const sizeKB = (fileData.length / 1024).toFixed(0);
        const sizeStr = sizeKB > 1024 ? `${(sizeKB/1024).toFixed(1)} MB` : `${sizeKB} KB`;
        const now = new Date().toISOString().split('T')[0];
        db.prepare('INSERT INTO documents (id, name, doc_type, category, size, owner_initials, owner_name, org_id, related_ref, uploaded_at, version, status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(id, fileName, fields.type||'Contract', 'Active', sizeStr, 'KB', 'Kim Brady', fields.org_id||'o1', fields.ref||null, now, '1.0', 'Draft');
        audit('document',id,'uploaded',{fileName, size:sizeStr, type:fields.type});
        return json(res, {id, fileName, size:sizeStr, success:true}, 201);
      }
      return json(res, {error:'No file received'}, 400);
    }

    // ── APPROVALS ──
    if (p === '/api/approvals' && method === 'GET') {
      return json(res, db.prepare('SELECT * FROM approvals ORDER BY request_date DESC').all());
    }
    const aprMatch = p.match(/^\/api\/approvals\/(.+)$/);
    if (aprMatch && method === 'PATCH') {
      const b = await parseBody(req); const id = aprMatch[1];
      if (b.status) db.prepare('UPDATE approvals SET status=?, updated_at=CURRENT_TIMESTAMP WHERE id=?').run(b.status, id);
      audit('approval',id,'patched',b);
      return json(res, db.prepare('SELECT * FROM approvals WHERE id=?').get(id));
    }

    // ── OBLIGATIONS ──
    if (p === '/api/obligations' && method === 'GET') {
      const cid = url.searchParams.get('contract_id');
      return json(res, cid ? db.prepare('SELECT * FROM obligations WHERE contract_id=?').all(cid) : db.prepare('SELECT * FROM obligations').all());
    }

    // ── PAYMENTS ──
    if (p === '/api/payments' && method === 'GET') {
      const cid = url.searchParams.get('contract_id');
      return json(res, cid ? db.prepare('SELECT * FROM payments WHERE contract_id=? ORDER BY payment_date DESC').all(cid) : db.prepare('SELECT * FROM payments ORDER BY payment_date DESC').all());
    }
    if (p === '/api/payments' && method === 'POST') {
      const b = await parseBody(req);
      const id = 'PAY-' + String(Date.now()).slice(-6);
      db.prepare('INSERT INTO payments (id,contract_id,amount,payment_date,category,payment_type,status,recorded_by) VALUES (?,?,?,?,?,?,?,?)').run(id,b.contract_id,b.amount,b.payment_date||new Date().toISOString().split('T')[0],b.category||'Labor',b.payment_type||'Invoice',b.status||'Pending',b.recorded_by||'');
      audit('payment',id,'created',b);
      return json(res, {id, success:true}, 201);
    }

    // ── DELIVERABLES ──
    if (p === '/api/deliverables' && method === 'GET') {
      const cid = url.searchParams.get('contract_id');
      return json(res, cid ? db.prepare('SELECT * FROM deliverables WHERE contract_id=? ORDER BY due_date').all(cid) : db.prepare('SELECT * FROM deliverables ORDER BY due_date').all());
    }
    if (p === '/api/deliverables' && method === 'POST') {
      const b = await parseBody(req);
      const id = 'DEL-' + String(Date.now()).slice(-6);
      db.prepare('INSERT INTO deliverables (id,title,contract_id,due_date,recurrence,status,owner_initials,owner_name,cdrl) VALUES (?,?,?,?,?,?,?,?,?)').run(id,b.title,b.contract_id,b.due_date,b.recurrence||'One-time',b.status||'Upcoming',b.owner_initials||'',b.owner_name||'',b.cdrl||'');
      audit('deliverable',id,'created',b);
      return json(res, {id, success:true}, 201);
    }
    const delMatch = p.match(/^\/api\/deliverables\/(.+)$/);
    if (delMatch && method === 'PATCH') {
      const b = await parseBody(req); const id = delMatch[1];
      if (b.status) db.prepare('UPDATE deliverables SET status=? WHERE id=?').run(b.status, id);
      audit('deliverable',id,'updated',b);
      return json(res, {id, success:true});
    }

    // ── AUDIT LOG ──
    if (p === '/api/audit' && method === 'GET') {
      const entity = url.searchParams.get('entity_id');
      return json(res, entity ? db.prepare('SELECT * FROM audit_log WHERE entity_id=? ORDER BY created_at DESC LIMIT 50').all(entity) : db.prepare('SELECT * FROM audit_log ORDER BY created_at DESC LIMIT 100').all());
    }

    // ── DASHBOARD STATS ──
    if (p === '/api/dashboard' && method === 'GET') {
      const orgId = url.searchParams.get('org_id');
      const where = orgId && orgId !== 'all' ? `WHERE org_id='${orgId}'` : '';
      const stages = ['Qualification','Pursuit','Pre-Proposal','Proposal Development','Submitted'];
      const stageQ = stages.map(s => `'${s}'`).join(',');

      return json(res, {
        pipeline: db.prepare(`SELECT COALESCE(SUM(value),0) as v FROM opportunities ${where ? where + ' AND' : 'WHERE'} stage IN (${stageQ})`).get().v,
        activeBids: db.prepare(`SELECT COUNT(*) as c FROM opportunities ${where ? where + ' AND' : 'WHERE'} stage IN (${stageQ})`).get().c,
        activeContracts: db.prepare(`SELECT COUNT(*) as c FROM contracts ${where ? where + ' AND' : 'WHERE'} status='Active'`).get().c,
        totalCeiling: db.prepare(`SELECT COALESCE(SUM(ceiling),0) as v FROM contracts ${where}`).get().v,
        totalFunded: db.prepare(`SELECT COALESCE(SUM(funded),0) as v FROM contracts ${where}`).get().v,
        pendingApprovals: db.prepare(`SELECT COUNT(*) as c FROM contracts ${where ? where + ' AND' : 'WHERE'} status='Pending Approval'`).get().c,
        renewalReview: db.prepare(`SELECT COUNT(*) as c FROM contracts ${where ? where + ' AND' : 'WHERE'} status='Renewal Review'`).get().c,
        openTasks: db.prepare(`SELECT COUNT(*) as c FROM tasks ${where ? where + ' AND' : 'WHERE'} status != 'Complete'`).get().c,
        overdueTasks: db.prepare(`SELECT COUNT(*) as c FROM tasks ${where ? where + ' AND' : 'WHERE'} status != 'Complete' AND due_date < date('now')`).get().c,
      });
    }

    return json(res, {error:'Not found'}, 404);
  }

  // ═══ HEALTH CHECK ═══
  if (p === '/health') return json(res, {status:'ok',app:'Relief360',uptime:process.uptime(),db:'connected'});

  // ═══ STATIC FILES ═══
  let fp = path.join(DIR, p === '/' ? '/index.html' : p.split('?')[0]);
  if (!fp.startsWith(DIR)) { res.writeHead(403); return res.end('Forbidden'); }
  const ext = path.extname(fp).toLowerCase();
  fs.readFile(fp, (err, data) => {
    if (err) {
      fs.readFile(path.join(DIR, 'index.html'), (e2, idx) => {
        if (e2) { res.writeHead(500); return res.end('Error'); }
        res.writeHead(200, {'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache'});
        res.end(idx);
      });
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[ext]||'application/octet-stream',
      'Cache-Control': ext==='.html' ? 'no-cache' : 'public, max-age=31536000',
      'X-Content-Type-Options':'nosniff','X-Frame-Options':'SAMEORIGIN',
    });
    res.end(data);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n  ✦ Relief360 Production Server`);
  console.log(`  ✦ http://0.0.0.0:${PORT}`);
  console.log(`  ✦ Database: SQLite (relief360.db)`);
  console.log(`  ✦ API: /api/*`);
  console.log(`  ✦ PID: ${process.pid} | ${new Date().toISOString()}\n`);
});

process.on('SIGTERM', () => { db.close(); server.close(() => process.exit(0)); });
process.on('SIGINT', () => { db.close(); server.close(() => process.exit(0)); });
