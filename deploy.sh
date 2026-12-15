#!/usr/bin/env bash
set -euo pipefail

# ═══════════════════════════════════════════════════════════════
# Relief360 — Production Deployment Script
# Works on AlmaLinux/RHEL/CentOS (dnf) and Ubuntu/Debian (apt)
# Deploys on port 5000 with Nginx reverse proxy, SSL-ready
# ═══════════════════════════════════════════════════════════════

APP_NAME="relief360"
APP_DIR="/var/www/${APP_NAME}"
REPO_URL="https://github.com/ksbrady01/Relief360-ContractsOnly.git"
PORT=5000
DOMAIN=""  # Set your domain, e.g. "app.reliefenterprise.com"
USER="nobody"
GROUP="nobody"

RED='\033[0;31m';GREEN='\033[0;32m';YELLOW='\033[1;33m';BLUE='\033[0;34m';BOLD='\033[1m';NC='\033[0m'
log(){ echo -e "${GREEN}${BOLD}[✓]${NC} $1"; }
warn(){ echo -e "${YELLOW}${BOLD}[!]${NC} $1"; }
err(){ echo -e "${RED}${BOLD}[✗]${NC} $1"; exit 1; }
info(){ echo -e "${BLUE}${BOLD}[→]${NC} $1"; }

# Detect package manager
if command -v dnf &>/dev/null; then
  PKG="dnf"; INSTALL="dnf install -y -q"
elif command -v yum &>/dev/null; then
  PKG="yum"; INSTALL="yum install -y -q"
elif command -v apt-get &>/dev/null; then
  PKG="apt"; INSTALL="apt-get install -y -qq"
else
  err "No supported package manager found (dnf/yum/apt)"
fi

echo ""
echo -e "${BOLD}═══════════════════════════════════════════════════════════${NC}"
echo -e "${BOLD}   Relief360 — Production Deployment${NC}"
echo -e "${BOLD}   Contracts & Bid Opportunities${NC}"
echo -e "${BOLD}   Package manager: ${PKG}${NC}"
echo -e "${BOLD}═══════════════════════════════════════════════════════════${NC}"
echo ""

[[ $EUID -ne 0 ]] && err "Run as root: sudo bash deploy.sh"

# ── SYSTEM UPDATE ──
info "Updating system..."
if [[ "$PKG" == "apt" ]]; then
  apt-get update -qq && apt-get upgrade -y -qq
else
  dnf update -y -q 2>/dev/null || yum update -y -q
fi
log "System updated"

# ── INSTALL NGINX ──
info "Installing Nginx..."
if ! command -v nginx &>/dev/null; then
  if [[ "$PKG" == "apt" ]]; then
    apt-get install -y -qq nginx
  else
    dnf install -y -q nginx 2>/dev/null || yum install -y -q nginx
  fi
fi
systemctl enable nginx --quiet 2>/dev/null || true
systemctl start nginx 2>/dev/null || true
log "Nginx installed"

# ── INSTALL NODE.JS 20 ──
info "Installing Node.js..."
if ! command -v node &>/dev/null || [[ "$(node -v | cut -d. -f1 | tr -d v)" -lt 18 ]]; then
  if [[ "$PKG" == "apt" ]]; then
    curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
    apt-get install -y -qq nodejs
  else
    # RHEL/AlmaLinux/CentOS
    curl -fsSL https://rpm.nodesource.com/setup_20.x | bash -
    $INSTALL nodejs
  fi
fi
log "Node.js $(node -v) installed"

# ── INSTALL GIT ──
command -v git &>/dev/null || $INSTALL git
log "Git ready"

# ── INSTALL CERTBOT ──
info "Installing Certbot..."
if ! command -v certbot &>/dev/null; then
  if [[ "$PKG" == "apt" ]]; then
    apt-get install -y -qq certbot python3-certbot-nginx
  else
    $INSTALL certbot python3-certbot-nginx 2>/dev/null || $INSTALL certbot 2>/dev/null || warn "Certbot install skipped — install manually for SSL"
  fi
fi
log "Certbot ready"

# ── SET USER/GROUP ──
if [[ "$PKG" != "apt" ]]; then
  USER="nginx"; GROUP="nginx"
  id nginx &>/dev/null || { USER="nobody"; GROUP="nobody"; }
else
  USER="www-data"; GROUP="www-data"
fi

# ── CLONE/PULL REPO ──
info "Setting up application..."
mkdir -p "${APP_DIR}"
if [[ -d "${APP_DIR}/.git" ]]; then
  cd "${APP_DIR}"
  git fetch origin main
  git reset --hard origin/main
  log "Repository updated"
else
  rm -rf "${APP_DIR}"
  git clone "${REPO_URL}" "${APP_DIR}"
  log "Repository cloned"
fi
cd "${APP_DIR}"

# ── INSTALL NPM DEPENDENCIES ──
info "Installing npm dependencies (SQLite)..."
cd "${APP_DIR}"

# Install build tools for better-sqlite3 native compilation
if [[ "$PKG" == "apt" ]]; then
  apt-get install -y -qq build-essential python3
else
  $INSTALL gcc gcc-c++ make python3 2>/dev/null || true
fi

npm install --production 2>&1 | tail -3
log "Dependencies installed"

# ── SERVER ALREADY IN REPO (server.js, db.js) ──
# Skip creating server.js — it's now in the repo with SQLite support
info "Server files found in repository"

# Legacy cleanup — remove inline server if deploy.sh created one before
if false; then
# ── CREATE NODE SERVER ──
info "Creating production server..."
cat > "${APP_DIR}/server.js" << 'SERVEREOF'
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 5000;
const DIR = __dirname;
const MIME = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'application/javascript; charset=utf-8','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.gif':'image/gif','.svg':'image/svg+xml','.ico':'image/x-icon','.woff':'font/woff','.woff2':'font/woff2'};

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, {'Content-Type':'application/json'});
    return res.end(JSON.stringify({status:'ok',app:'Relief360',uptime:process.uptime(),pid:process.pid,time:new Date().toISOString()}));
  }
  let fp = path.join(DIR, req.url === '/' ? '/index.html' : req.url.split('?')[0]);
  if (!fp.startsWith(DIR)) { res.writeHead(403); return res.end('Forbidden'); }
  const ext = path.extname(fp).toLowerCase();
  fs.readFile(fp, (err, data) => {
    if (err) {
      fs.readFile(path.join(DIR, 'index.html'), (e2, idx) => {
        if (e2) { res.writeHead(500); return res.end('Error'); }
        res.writeHead(200, {'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','X-Frame-Options':'SAMEORIGIN'});
        res.end(idx);
      });
      return;
    }
    const h = {'Content-Type':MIME[ext]||'application/octet-stream','X-Content-Type-Options':'nosniff','X-Frame-Options':'SAMEORIGIN','X-XSS-Protection':'1; mode=block','Referrer-Policy':'strict-origin-when-cross-origin'};
    h['Cache-Control'] = ext==='.html' ? 'no-cache, no-store, must-revalidate' : 'public, max-age=31536000, immutable';
    res.writeHead(200, h);
    res.end(data);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n  ✦ Relief360 Production Server`);
  console.log(`  ✦ http://0.0.0.0:${PORT}`);
  console.log(`  ✦ PID: ${process.pid} | ${new Date().toISOString()}\n`);
});
process.on('SIGTERM', () => { server.close(() => process.exit(0)); });
process.on('SIGINT', () => { server.close(() => process.exit(0)); });
SERVEREOF

cat > "${APP_DIR}/package.json" << 'PKGEOF'
{"name":"relief360","version":"1.0.0","main":"server.js","scripts":{"start":"node server.js"}}
PKGEOF
fi  # end of legacy if false block
log "Server ready (SQLite database)"

# ── PERMISSIONS ──
chown -R ${USER}:${GROUP} "${APP_DIR}"
chmod -R 755 "${APP_DIR}"
log "Permissions set"

# ── SYSTEMD SERVICE ──
info "Creating systemd service..."
cat > "/etc/systemd/system/${APP_NAME}.service" << SVCEOF
[Unit]
Description=Relief360 Contracts & Bid Opportunities
After=network.target

[Service]
Type=simple
User=${USER}
Group=${GROUP}
WorkingDirectory=${APP_DIR}
ExecStart=/usr/bin/node ${APP_DIR}/server.js
Restart=always
RestartSec=5
Environment=NODE_ENV=production
Environment=PORT=${PORT}
StandardOutput=journal
StandardError=journal
SyslogIdentifier=${APP_NAME}

[Install]
WantedBy=multi-user.target
SVCEOF

systemctl daemon-reload
systemctl enable "${APP_NAME}" --quiet
systemctl restart "${APP_NAME}"
sleep 2
log "Service started"

# ── CONFIGURE NGINX ──
info "Configuring Nginx..."

# Find nginx config dir
if [[ -d /etc/nginx/sites-available ]]; then
  NGINX_CONF="/etc/nginx/sites-available/${APP_NAME}"
  NGINX_ENABLED="/etc/nginx/sites-enabled/${APP_NAME}"
  rm -f /etc/nginx/sites-enabled/default 2>/dev/null || true
elif [[ -d /etc/nginx/conf.d ]]; then
  NGINX_CONF="/etc/nginx/conf.d/${APP_NAME}.conf"
  NGINX_ENABLED=""
  # Remove default on RHEL-based
  rm -f /etc/nginx/conf.d/default.conf 2>/dev/null || true
  # Also clear default server in main config
  if grep -q "server {" /etc/nginx/nginx.conf 2>/dev/null; then
    # Backup and strip default server block from nginx.conf
    cp /etc/nginx/nginx.conf /etc/nginx/nginx.conf.bak
    # Create a clean nginx.conf that includes conf.d
    cat > /etc/nginx/nginx.conf << 'NGXMAIN'
user nginx;
worker_processes auto;
error_log /var/log/nginx/error.log;
pid /run/nginx.pid;

include /usr/share/nginx/modules/*.conf;

events {
    worker_connections 1024;
}

http {
    log_format  main  '$remote_addr - $remote_user [$time_local] "$request" '
                      '$status $body_bytes_sent "$http_referer" '
                      '"$http_user_agent" "$http_x_forwarded_for"';
    access_log  /var/log/nginx/access.log  main;

    sendfile            on;
    tcp_nopush          on;
    keepalive_timeout   65;
    types_hash_max_size 4096;
    client_max_body_size 50m;

    include             /etc/nginx/mime.types;
    default_type        application/octet-stream;

    include /etc/nginx/conf.d/*.conf;
}
NGXMAIN
  fi
else
  err "Cannot find Nginx config directory"
fi

cat > "${NGINX_CONF}" << NGXEOF
# Relief360 Production — Nginx
limit_req_zone \$binary_remote_addr zone=r360:10m rate=30r/s;

server {
    listen 80;
    listen [::]:80;
    server_name ${DOMAIN:-_};

    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-XSS-Protection "1; mode=block" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;

    gzip on;
    gzip_vary on;
    gzip_min_length 256;
    gzip_proxied any;
    gzip_comp_level 6;
    gzip_types text/plain text/css text/xml text/javascript application/json application/javascript application/xml image/svg+xml;

    limit_req zone=r360 burst=50 nodelay;

    location = /health {
        proxy_pass http://127.0.0.1:${PORT};
        access_log off;
    }

    location ~* \.(js|css|png|jpg|jpeg|gif|ico|svg|woff|woff2|ttf|eot)$ {
        proxy_pass http://127.0.0.1:${PORT};
        expires 1y;
        add_header Cache-Control "public, immutable";
        access_log off;
    }

    location / {
        proxy_pass http://127.0.0.1:${PORT};
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_cache_bypass \$http_upgrade;
    }

    location ~ /\. { deny all; }
}
NGXEOF

# Enable site (Debian/Ubuntu style)
if [[ -n "${NGINX_ENABLED:-}" ]]; then
  ln -sf "${NGINX_CONF}" "${NGINX_ENABLED}"
fi

# Test and reload
nginx -t 2>&1 && systemctl reload nginx
log "Nginx configured"

# ── SSL ──
if [[ -n "${DOMAIN}" ]]; then
  info "Setting up SSL for ${DOMAIN}..."
  certbot --nginx -d "${DOMAIN}" --non-interactive --agree-tos --email admin@${DOMAIN} --redirect 2>/dev/null || warn "SSL failed — ensure DNS points here, then: sudo certbot --nginx -d ${DOMAIN}"
else
  warn "No domain set — app available via IP. For SSL, run: sudo certbot --nginx -d yourdomain.com"
fi

# ── FIREWALL ──
info "Configuring firewall..."
if command -v firewall-cmd &>/dev/null; then
  firewall-cmd --permanent --add-service=http 2>/dev/null || true
  firewall-cmd --permanent --add-service=https 2>/dev/null || true
  firewall-cmd --permanent --add-port=5000/tcp 2>/dev/null || true
  firewall-cmd --permanent --add-port=9000/tcp 2>/dev/null || true
  firewall-cmd --reload 2>/dev/null || true
  log "firewalld rules set"
elif command -v ufw &>/dev/null; then
  ufw allow 80/tcp >/dev/null 2>&1 || true
  ufw allow 443/tcp >/dev/null 2>&1 || true
  ufw allow 5000/tcp >/dev/null 2>&1 || true
  log "ufw rules set"
else
  warn "No firewall tool found — ensure ports 80, 443, 5000 are open"
fi

# ── UPDATE SCRIPT ──
cat > "${APP_DIR}/update.sh" << 'UPDEOF'
#!/usr/bin/env bash
set -euo pipefail
echo "⟳ Updating Relief360..."
cd /var/www/relief360
git fetch origin main
git reset --hard origin/main
sudo systemctl restart relief360
sleep 2
echo "✓ Updated and restarted"
curl -s http://localhost:5000/health
UPDEOF
chmod +x "${APP_DIR}/update.sh"
log "Update script: ${APP_DIR}/update.sh"

# ── WEBHOOK AUTO-DEPLOY ──
info "Creating webhook auto-deploy..."
cat > "${APP_DIR}/webhook.js" << 'WHEOF'
const http = require('http');
const { execSync } = require('child_process');
const crypto = require('crypto');
const SECRET = process.env.WEBHOOK_SECRET || 'relief360-deploy';
http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/deploy') {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      try {
        const p = JSON.parse(body);
        if (p.ref === 'refs/heads/main') {
          console.log(`[${new Date().toISOString()}] Deploying...`);
          execSync('/var/www/relief360/update.sh', {stdio:'inherit'});
          res.writeHead(200); res.end('OK');
        } else { res.writeHead(200); res.end('Skip'); }
      } catch(e) { console.error(e); res.writeHead(500); res.end('Err'); }
    });
  } else { res.writeHead(404); res.end(); }
}).listen(9000, () => console.log('Webhook on :9000'));
WHEOF

cat > "/etc/systemd/system/${APP_NAME}-webhook.service" << WHSVC
[Unit]
Description=Relief360 Webhook Auto-Deploy
After=network.target
[Service]
Type=simple
User=root
WorkingDirectory=${APP_DIR}
ExecStart=/usr/bin/node ${APP_DIR}/webhook.js
Restart=always
RestartSec=10
[Install]
WantedBy=multi-user.target
WHSVC

systemctl daemon-reload
systemctl enable "${APP_NAME}-webhook" --quiet
systemctl start "${APP_NAME}-webhook"
log "Webhook listener on port 9000"

# ── SELINUX (RHEL/AlmaLinux) ──
if command -v setsebool &>/dev/null; then
  info "Configuring SELinux..."
  setsebool -P httpd_can_network_connect 1 2>/dev/null || true
  log "SELinux: httpd_can_network_connect enabled"
fi

# ── VERIFY ──
info "Verifying deployment..."
sleep 2
if curl -sf http://localhost:${PORT}/health >/dev/null 2>&1; then
  HEALTH=$(curl -s http://localhost:${PORT}/health)
  log "Application running! Health: ${HEALTH}"
else
  warn "Direct port check failed — trying via nginx..."
  if curl -sf http://localhost/health >/dev/null 2>&1; then
    log "Application running via Nginx!"
  else
    echo ""
    warn "Service status:"
    systemctl status ${APP_NAME} --no-pager -l || true
    echo ""
    warn "Recent logs:"
    journalctl -u ${APP_NAME} -n 20 --no-pager || true
    err "Deployment may have issues — check output above"
  fi
fi

# ── DONE ──
VPS_IP=$(hostname -I 2>/dev/null | awk '{print $1}' || echo "YOUR_IP")
echo ""
echo -e "${BOLD}═══════════════════════════════════════════════════════════${NC}"
echo -e "${GREEN}${BOLD}   ✦ Relief360 Deployed Successfully!${NC}"
echo -e "${BOLD}═══════════════════════════════════════════════════════════${NC}"
echo ""
echo -e "   ${BOLD}Live URL:${NC}       http://${VPS_IP}"
echo -e "   ${BOLD}Direct:${NC}         http://${VPS_IP}:${PORT}"
echo -e "   ${BOLD}Health:${NC}         http://${VPS_IP}:${PORT}/health"
echo -e "   ${BOLD}App Dir:${NC}        ${APP_DIR}"
echo -e "   ${BOLD}Service:${NC}        systemctl status ${APP_NAME}"
echo -e "   ${BOLD}Logs:${NC}           journalctl -u ${APP_NAME} -f"
echo -e "   ${BOLD}Update:${NC}         bash ${APP_DIR}/update.sh"
echo -e "   ${BOLD}Webhook:${NC}        Port 9000 (GitHub auto-deploy)"
echo ""
echo -e "   ${YELLOW}Commands:${NC}"
echo -e "   sudo systemctl restart ${APP_NAME}"
echo -e "   sudo systemctl status ${APP_NAME}"
echo -e "   sudo bash ${APP_DIR}/update.sh"
echo ""
if [[ -z "${DOMAIN}" ]]; then
echo -e "   ${YELLOW}For SSL:${NC} sudo certbot --nginx -d yourdomain.com"
echo ""
fi
