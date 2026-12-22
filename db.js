// Relief360 — SQLite Database Layer
const Database = require('better-sqlite3');
const path = require('path');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'relief360.db');
const db = new Database(DB_PATH);

// Enable WAL mode for better concurrent performance
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// ═══ SCHEMA ═══
db.exec(`
CREATE TABLE IF NOT EXISTS organizations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  short_name TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS opportunities (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  agency TEXT,
  service_type TEXT,
  value REAL DEFAULT 0,
  stage TEXT DEFAULT 'Qualification',
  owner_initials TEXT,
  owner_name TEXT,
  org_id TEXT REFERENCES organizations(id),
  readiness INTEGER DEFAULT 0,
  risk TEXT DEFAULT 'Medium',
  due_date TEXT,
  naics TEXT,
  solicitation TEXT,
  notes TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS contracts (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  customer TEXT,
  org_id TEXT REFERENCES organizations(id),
  owner_initials TEXT,
  owner_name TEXT,
  contract_type TEXT DEFAULT 'Government',
  start_date TEXT,
  end_date TEXT,
  ceiling REAL DEFAULT 0,
  funded REAL DEFAULT 0,
  status TEXT DEFAULT 'Draft',
  customer_contract_num TEXT DEFAULT '',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS modifications (
  id TEXT PRIMARY KEY,
  contract_id TEXT REFERENCES contracts(id),
  title TEXT NOT NULL,
  description TEXT,
  status TEXT DEFAULT 'Proposed',
  mod_date TEXT,
  changes TEXT, -- JSON array
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  priority TEXT DEFAULT 'Medium',
  status TEXT DEFAULT 'To Do',
  category TEXT DEFAULT 'Administrative',
  owner_initials TEXT,
  owner_name TEXT,
  org_id TEXT REFERENCES organizations(id),
  due_date TEXT,
  related_ref TEXT,
  related_type TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  doc_type TEXT,
  category TEXT,
  size TEXT,
  owner_initials TEXT,
  owner_name TEXT,
  org_id TEXT REFERENCES organizations(id),
  related_ref TEXT,
  uploaded_at TEXT,
  version TEXT DEFAULT '1.0',
  status TEXT DEFAULT 'Draft',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS approvals (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  approval_type TEXT,
  related_ref TEXT,
  requestor_initials TEXT,
  requestor_name TEXT,
  request_date TEXT,
  amount TEXT,
  status TEXT DEFAULT 'Pending',
  priority TEXT DEFAULT 'Medium',
  description TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS obligations (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  contract_id TEXT REFERENCES contracts(id),
  due_date TEXT,
  recurrence TEXT,
  status TEXT DEFAULT 'Upcoming',
  owner TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  changes TEXT, -- JSON
  user_name TEXT DEFAULT 'System',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT DEFAULT 'User',
  org_id TEXT REFERENCES organizations(id),
  email TEXT,
  avatar_initials TEXT,
  last_login DATETIME,
  active INTEGER DEFAULT 1,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  contract_id TEXT REFERENCES contracts(id),
  amount REAL NOT NULL,
  payment_date TEXT,
  category TEXT,
  payment_type TEXT,
  status TEXT DEFAULT 'Pending',
  recorded_by TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS deliverables (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  contract_id TEXT REFERENCES contracts(id),
  due_date TEXT,
  recurrence TEXT,
  status TEXT DEFAULT 'Upcoming',
  owner_initials TEXT,
  owner_name TEXT,
  cdrl TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
`);

// ═══ SEED USERS ═══
function seedUsers() {
  const count = db.prepare('SELECT COUNT(*) as c FROM users').get().c;
  if (count > 0) return;
  const users = [
    ['admin','admin','Kim Brady','Administrator','o1','kbrady@reliefenterprise.com','KB'],
    ['jthomas','pass123','James Thomas','Program Manager','o1','jthomas@reliefenterprise.com','JT'],
    ['mgarcia','pass123','Maria Garcia','Contracts Officer','o1','mgarcia@reliefenterprise.com','MG'],
    ['rwilson','pass123','Robert Wilson','Project Manager','o2','rwilson@relieftexas.com','RW'],
    ['spatel','pass123','Sandra Patel','Project Manager','o3','spatel@zlynxenterprise.com','SP'],
    ['cwilliams','reliefadmin','Calvin Williams','Administrator','o1','cwilliams@reliefenterprise.com','CW'],
  ];
  const ins = db.prepare('INSERT INTO users (username,password,full_name,role,org_id,email,avatar_initials) VALUES (?,?,?,?,?,?,?)');
  users.forEach(u => ins.run(...u));
}

// ═══ SEED DATA ═══
function seedIfEmpty() {
  const count = db.prepare('SELECT COUNT(*) as c FROM organizations').get().c;
  if (count > 0) { seedUsers(); return; }

  console.log('  ✦ Seeding database...');

  // Organizations
  const insOrg = db.prepare('INSERT INTO organizations (id, name, short_name) VALUES (?, ?, ?)');
  insOrg.run('o1', 'Relief Enterprise, Inc.', 'Relief Enterprise');
  insOrg.run('o2', 'Relief Texas', 'Relief Texas');
  insOrg.run('o3', 'Zlynx Enterprise', 'Zlynx Enterprise');

  // Opportunities
  const insOpp = db.prepare('INSERT INTO opportunities (id,title,agency,service_type,value,stage,owner_initials,owner_name,org_id,readiness,risk,due_date,naics,solicitation) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
  const AG = ['GSA','DHS','VA','USACE','DoD','HHS','USDA','DOT'];
  const SV = ['Janitorial Services','Facility Services','Grounds Maintenance','Facility Support','Facilities Ops & Maint.'];
  const OW = [{i:'MC',n:'M. Carter'},{i:'AR',n:'A. Rodriguez'},{i:'JP',n:'J. Patel'},{i:'JR',n:'J. Rivera'},{i:'SP',n:'S. Patel'},{i:'RL',n:'R. Lawson'},{i:'EM',n:'E. Morgan'},{i:'JD',n:'J. Davis'}];
  const STG = ['Qualification','Pursuit','Pre-Proposal','Proposal Development','Submitted'];
  const titles = ['General Janitorial – Region 4','Facilities Ops & Maintenance','Grounds Maintenance – North','Janitorial – Federal Complex','Facility Support – Multi-Site','Janitorial – Southwest','Facilities Ops – Region 2','Grounds Maintenance – North','Janitorial – Region 5','Facility Support – East','Facility Services – Medical','Janitorial & Facility – HQ','Grounds Maintenance – Central','Janitorial Maintenance Svcs','Facility Support – West Coast','General Janitorial – Region 3','Building Maintenance – Midwest','Grounds & Exterior – SE','Janitorial – Installation A','Federal Facility Cleaning','Custodial – Region 1','Maintenance & Janitorial – B','Facility Services – Training','Grounds – Installation C'];
  const vals = [4750000,3620000,2980000,2450000,1860000,1740000,1320000,1140000,1950000,1970000,1230000,1860000,3195000,150000,2100000,385000,265000,1680000,890000,1420000,760000,980000,1550000,670000];
  const sa = [3,2,1,1,0,0,1,1,2,3,2,3,0,4,3,4,4,0,2,1,0,3,2,4];
  const rd = [78,65,71,68,52,48,72,60,62,76,58,74,46,100,82,100,100,55,64,69,43,70,56,100];
  const rk = [1,1,0,1,2,1,0,1,0,1,1,0,1,0,1,0,0,2,1,0,2,1,1,0];
  const dd = ['2026-01-06','2026-01-08','2026-01-13','2026-01-16','2026-01-20','2026-02-02','2026-01-27','2026-02-03','2026-01-29','2026-01-22','2026-02-04','2026-01-26','2026-02-05','2025-12-29','2026-01-10','2025-12-18','2025-12-20','2026-02-10','2026-01-15','2026-02-01','2026-02-15','2026-01-30','2026-02-08','2025-12-15'];
  const RK = ['Low','Medium','High'];
  const orgs = ['o1','o2','o3'];

  const insOppMany = db.transaction(() => {
    titles.forEach((t, i) => {
      insOpp.run(`OP-0${26431+i*46}`,t,AG[i%8],SV[i%5],vals[i],STG[sa[i]],OW[i%8].i,OW[i%8].n,orgs[i%3],rd[i],RK[rk[i]],dd[i],'561720',`SOL-2026-${1000+i}`);
    });
  });
  insOppMany();

  // Contracts
  const insCon = db.prepare('INSERT INTO contracts (id,title,customer,org_id,owner_initials,owner_name,contract_type,start_date,end_date,ceiling,funded,status,customer_contract_num) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)');
  const CU = ['U.S. General Services Admin. (GSA)','U.S. Dept. of Veterans Affairs (VA)','U.S. Dept. of Homeland Security (DHS)','U.S. Army Corps of Engineers (USACE)','U.S. Dept. of Defense (DoD)','U.S. Dept. of HHS','U.S. Dept. of Agriculture (USDA)','U.S. Dept. of Transportation (DOT)'];
  const contracts = [
    ['FA-00127','Federal Janitorial Services',CU[0],'o1','MC','M. Carter','Government','2024-01-01','2026-12-31',3600000,2400000,'Active','GS-07F-0127-MOD04'],
    ['FA-00131','Grounds Maintenance Services',CU[1],'o2','JR','J. Rivera','Government','2024-04-01','2026-09-30',1200000,600000,'Pending Approval','VA-257-14-D-0131'],
    ['FA-00134','Facility Services Operations',CU[2],'o1','SP','S. Patel','Government','2025-01-01','2027-12-31',5000000,3750000,'Active','HSCEDM-15-D-0134-MOD02'],
    ['FA-00139','Janitorial & Facility Support',CU[6],'o3','RL','R. Lawson','Service Agreement','2023-07-01','2026-06-30',2000000,1200000,'Renewal Review','AG-3142-S-23-0139-MOD02'],
    ['FA-00142','Grounds & Exterior Maint.',CU[7],'o3','EM','E. Morgan','Government','2024-01-01','2026-12-31',1800000,1440000,'Active','DTFH-61-14-D-0142'],
    ['FA-00145','Building Custodial Services',CU[0],'o1','MC','M. Carter','Government','2025-04-01','2027-03-31',2800000,1900000,'Active','GS-07F-0145'],
    ['FA-00148','Facility Maint. – Region 3',CU[4],'o2','AR','A. Rodriguez','Subcontract','2024-09-01','2026-08-15',1500000,800000,'Pending Approval','W912DY-24-D-0148'],
    ['FA-00151','Janitorial – Medical Center',CU[5],'o3','SP','S. Patel','Government','2024-12-01','2026-11-30',3200000,2100000,'Active','HHSM-500-24-0151-MOD01'],
    ['FA-00154','Grounds – Installation Site',CU[4],'o1','JP','J. Patel','Government','2025-07-01','2027-06-30',900000,450000,'Active','W912DY-25-D-0154'],
    ['FA-00157','Exterior Maint. – Complex',CU[1],'o3','EM','E. Morgan','Service Agreement','2023-05-01','2026-04-30',1100000,880000,'Renewal Review','VA-257-13-S-0157-MOD01'],
  ];
  const insConMany = db.transaction(() => { contracts.forEach(c => insCon.run(...c)); });
  insConMany();

  // Modifications
  const insMod = db.prepare('INSERT INTO modifications (id,contract_id,title,description,status,mod_date,changes) VALUES (?,?,?,?,?,?,?)');
  const mods = [
    ['MOD-001','FA-00127','Incremental Funding','Added $600K funding for continued base year performance.','Applied','2024-06-15','[{"f":"Funded Amount","c":"$600,000","p":"$1,200,000","a":"accept"}]'],
    ['MOD-002','FA-00127','Scope Adjustment','Added Building D to scope. Ceiling increased by $400K.','Applied','2025-01-10','[{"f":"Scope","c":"3 buildings","p":"4 buildings","a":"accept"},{"f":"Ceiling","c":"$3,200,000","p":"$3,600,000","a":"accept"}]'],
    ['MOD-003','FA-00127','Key Personnel Change','Replaced PM due to reassignment. No cost impact.','Applied','2025-08-20','[{"f":"Project Manager","c":"T. Williams","p":"M. Carter","a":"accept"}]'],
    ['MOD-004','FA-00127','Option Year 1 Exercise','Government exercises Option Year 1. Period extended 1 year, additional $180K obligated.','Proposed','2026-01-15','[{"f":"End Date","c":"31 Dec 2026","p":"31 Dec 2027","a":null},{"f":"Funded Amount","c":"$840,000","p":"$1,020,000","a":null},{"f":"Option Period","c":"Base Year","p":"Option Year 1","a":null}]'],
    ['MOD-005','FA-00131','Initial Funding','Initial obligation of funds for base period.','Applied','2024-10-01','[{"f":"Funded Amount","c":"$0","p":"$600,000","a":"accept"}]'],
    ['MOD-006','FA-00134','Base Period Funding','Incremental funding added for expanded operations.','Applied','2025-04-15','[{"f":"Funded Amount","c":"$2,000,000","p":"$3,750,000","a":"accept"}]'],
    ['MOD-007','FA-00134','CLIN 003 Addition','Added emergency response CLIN. Ceiling adjusted.','Applied','2025-11-01','[{"f":"CLINs","c":"2 CLINs","p":"3 CLINs","a":"accept"},{"f":"Ceiling","c":"$4,500,000","p":"$5,000,000","a":"accept"}]'],
  ];
  const insModMany = db.transaction(() => { mods.forEach(m => insMod.run(...m)); });
  insModMany();

  // Tasks
  const insTask = db.prepare('INSERT INTO tasks (id,title,description,priority,status,category,owner_initials,owner_name,org_id,due_date,related_ref,related_type) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
  const tasks = [
    ['TSK-001','Complete Past Performance write-up','Draft 3 past performance citations for OP-026431 proposal.','High','In Progress','Proposal','MC','M. Carter','o1','2026-01-04','OP-026431','opp'],
    ['TSK-002','Review amendment SOL-2026-1000','Review posted amendment for Region 4 solicitation.','Critical','To Do','Review','AR','A. Rodriguez','o1','2026-01-03','OP-026431','opp'],
    ['TSK-003','Submit insurance certificate','Annual insurance certificate due for FA-00127.','Medium','To Do','Compliance','JD','J. Davis','o1','2026-03-01','FA-00127','con'],
    ['TSK-004','Pricing volume – final review','Final review of pricing volume for Facilities Ops bid.','High','In Review','Proposal','JP','J. Patel','o1','2026-01-05','OP-026477','opp'],
    ['TSK-005','MOD-004 approval routing','Route MOD-004 through contracting officer for approval.','Critical','In Progress','Contract','MC','M. Carter','o1','2026-01-20','FA-00127','con'],
    ['TSK-006','Update staffing plan','Update staffing plan for Region 5 contract.','Medium','To Do','Deliverable','SP','S. Patel','o3','2026-01-31','FA-00151','con'],
    ['TSK-007','Prepare renewal package','Compile renewal package for FA-00139.','High','In Progress','Contract','RL','R. Lawson','o3','2026-02-15','FA-00139','con'],
    ['TSK-008','Quality inspection report','Conduct Q1 quality inspection at Federal Complex.','Medium','To Do','Deliverable','MC','M. Carter','o1','2026-02-15','FA-00127','con'],
    ['TSK-009','Teaming agreement – USACE bid','Finalize teaming agreement for Grounds Maintenance opportunity.','High','In Review','Administrative','JP','J. Patel','o1','2026-01-10','OP-026523','opp'],
    ['TSK-010','Monthly invoice – FA-00134','Prepare and submit December invoice.','Medium','Complete','Administrative','SP','S. Patel','o1','2025-12-31','FA-00134','con'],
  ];
  const insTaskMany = db.transaction(() => { tasks.forEach(t => insTask.run(...t)); });
  insTaskMany();

  // Obligations
  const insObl = db.prepare('INSERT INTO obligations (id,title,contract_id,due_date,recurrence,status,owner) VALUES (?,?,?,?,?,?,?)');
  [
    ['OBL-001','Monthly Performance Report','FA-00127','2026-01-31','Monthly','Complete','M. Carter'],
    ['OBL-002','Quality Control Inspection','FA-00127','2026-02-15','Quarterly','Upcoming','M. Carter'],
    ['OBL-003','Annual Insurance Certificate','FA-00127','2026-03-01','Annual','Upcoming','J. Davis'],
    ['OBL-004','Staffing Plan','FA-00134','2025-02-01','One-time','Complete','S. Patel'],
    ['OBL-005','Renewal Decision Notice','FA-00139','2026-03-31','One-time','Overdue','R. Lawson'],
  ].forEach(o => insObl.run(...o));

  // Payments
  const insPay = db.prepare('INSERT INTO payments (id,contract_id,amount,payment_date,category,payment_type,status,recorded_by) VALUES (?,?,?,?,?,?,?,?)');
  [
    ['PAY-001','FA-00127',125000,'2025-12-15','Labor','Monthly Invoice','Paid','M. Garcia'],
    ['PAY-002','FA-00127',125000,'2026-01-15','Labor','Monthly Invoice','Pending',''],
    ['PAY-003','FA-00134',425000,'2025-12-31','Operations','Quarterly Invoice','Paid','S. Patel'],
    ['PAY-004','FA-00131',95000,'2025-12-20','Grounds','Monthly Invoice','Paid','D. Rivera'],
    ['PAY-005','FA-00142',75000,'2026-01-01','Maintenance','Monthly Invoice','Overdue',''],
    ['PAY-006','FA-00148',112500,'2025-11-30','Labor','Monthly Invoice','Paid','J. Thomas'],
    ['PAY-007','FA-00151',85000,'2026-01-15','Medical','Monthly Invoice','Scheduled',''],
    ['PAY-008','FA-00134',425000,'2026-03-31','Operations','Quarterly Invoice','Scheduled',''],
  ].forEach(p => insPay.run(...p));

  // Deliverables
  const insDel = db.prepare('INSERT INTO deliverables (id,title,contract_id,due_date,recurrence,status,owner_initials,owner_name,cdrl) VALUES (?,?,?,?,?,?,?,?,?)');
  [
    ['DEL-001','Monthly Performance Report','FA-00127','2026-01-31','Monthly','Upcoming','KB','Kim Brady','CDRL-A001'],
    ['DEL-002','Quality Control Plan','FA-00134','2025-02-10','One-time','Delivered','SP','S. Patel','CDRL-B001'],
    ['DEL-003','Staffing Plan Update','FA-00151','2026-01-31','Quarterly','In Progress','SP','S. Patel','CDRL-C001'],
    ['DEL-004','Annual Insurance Certificate','FA-00127','2026-03-01','Annual','Upcoming','JD','J. Davis','CDRL-A002'],
    ['DEL-005','Safety Incident Report','FA-00142','2026-01-15','As needed','Not Required','AL','A. Lopez',''],
    ['DEL-006','Q1 Financial Summary','FA-00134','2026-04-15','Quarterly','Upcoming','SP','S. Patel','CDRL-B002'],
    ['DEL-007','Transition Plan','FA-00157','2026-02-28','One-time','In Progress','AL','A. Lopez','CDRL-D001'],
    ['DEL-008','Monthly Invoice – Dec','FA-00134','2025-12-31','Monthly','Delivered','SP','S. Patel',''],
    ['DEL-009','Phase-In Completion Report','FA-00145','2025-07-31','One-time','Delivered','KB','Kim Brady','CDRL-E001'],
    ['DEL-010','Environmental Compliance Cert.','FA-00127','2026-06-01','Annual','Upcoming','JD','J. Davis','CDRL-A003'],
  ].forEach(d => insDel.run(...d));

  // Audit log entries
  const insAudit = db.prepare('INSERT INTO audit_log (entity_type, entity_id, action, changes, user_name, created_at) VALUES (?,?,?,?,?,?)');
  [
    ['contract','FA-00127','created','{"title":"Federal Janitorial – Region 4","status":"Active"}','Kim Brady','2024-01-05 09:00:00'],
    ['contract','FA-00131','created','{"title":"Grounds Maintenance Services","status":"Active"}','Kim Brady','2024-02-10 10:30:00'],
    ['contract','FA-00134','created','{"title":"Facility Services Operations","status":"Active"}','James Thomas','2024-01-15 11:00:00'],
    ['opportunity','OP-026431','created','{"title":"General Janitorial – Region 4","stage":"Qualification"}','James Thomas','2025-12-01 08:45:00'],
    ['opportunity','OP-026431','stage_changed','{"field":"Stage","old":"Qualification","new":"Pursuit"}','James Thomas','2025-12-15 14:20:00'],
    ['opportunity','OP-026477','created','{"title":"Facilities Ops & Maintenance","stage":"Qualification"}','Kim Brady','2025-12-05 09:30:00'],
    ['contract','FA-00127','funding_updated','{"field":"Funded Amount","old":"$1,350,000","new":"$1,530,000"}','Maria Garcia','2026-01-10 14:28:00'],
    ['contract','FA-00127','modification_added','{"field":"MOD-004 Option Year Exercise","new":"Proposed"}','Kim Brady','2026-01-12 10:15:00'],
    ['task','TSK-001','created','{"title":"Prepare SOW for Region 4","status":"To Do"}','Kim Brady','2025-12-28 09:00:00'],
    ['task','TSK-002','status_changed','{"field":"Status","old":"To Do","new":"In Progress"}','James Thomas','2026-01-08 11:20:00'],
    ['contract','FA-00134','status_changed','{"field":"Status","old":"Active","new":"Renewal Review"}','S. Patel','2026-01-09 16:45:00'],
    ['document','FA-00131','uploaded','{"file":"Insurance Certificate 2026.pdf","version":"1.0"}','J. Davis','2026-01-12 15:00:00'],
    ['opportunity','OP-026523','bid_decision','{"field":"Decision","new":"Approved — Bid"}','Kim Brady','2026-01-10 10:30:00'],
    ['payment','FA-00151','recorded','{"amount":"$85,000","type":"Monthly Invoice"}','S. Patel','2026-01-11 14:00:00'],
    ['contract','FA-00139','status_changed','{"field":"Status","old":"Active","new":"Renewal Review"}','R. Lawson','2026-01-11 09:45:00'],
    ['opportunity','OP-026569','created','{"title":"RFP Region 2 Services","stage":"Qualification"}','James Thomas','2026-01-10 16:30:00'],
    ['contract','FA-00127','esignature_sent','{"field":"MOD-003 Amendment","new":"Pending Signatures"}','Kim Brady','2026-01-12 11:15:00'],
    ['payment','FA-00142','overdue','{"field":"Monthly Invoice","old":"Due Jan 1","new":"Overdue"}','System','2026-01-09 00:00:00'],
    ['approval','APR-005','approved','{"title":"Teaming Agreement – USACE"}','Maria Garcia','2025-12-20 15:00:00'],
    ['approval','APR-007','approved','{"title":"Q4 Invoice FA-00134","amount":"$425,000"}','Kim Brady','2025-12-30 11:00:00'],
    ['task','TSK-004','status_changed','{"field":"Status","old":"In Progress","new":"In Review"}','Maria Garcia','2026-01-05 10:00:00'],
    ['system','SYSTEM','initialized','{"tables":14,"records":"production seed data"}','System','2026-01-01 00:00:00'],
  ].forEach(a => insAudit.run(...a));

  console.log('  ✦ Database seeded successfully');
  seedUsers();
}

seedIfEmpty();

module.exports = db;
