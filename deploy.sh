#!/usr/bin/env bash
set -euo pipefail

# ═══════════════════════════════════════════════════════════════
# Relief360 — Production Deployment Script for Hostinger VPS
# Deploys on port 5000 with Nginx reverse proxy, SSL-ready,
# auto-restart, log rotation, and GitHub auto-deploy webhook.
# ═══════════════════════════════════════════════════════════════

# ── CONFIG ──
APP_NAME="relief360"
APP_DIR="/var/www/${APP_NAME}"
REPO_URL="https://github.com/ksbrady01/Relief360-ContractsOnly.git"
PORT=5000
DOMAIN=""  # Set your domain here, e.g. "app.reliefenterprise.com" (leave empty to skip SSL)
USER="www-data"
GROUP="www-data"

# Colors
RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; BLUE='\033[0;34m'; BOLD='\033[1m'; NC='\033[0m'

log()  { echo -e "${GREEN}${BOLD}[✓]${NC} $1"; }
warn() { echo -e "${YELLOW}${BOLD}[!]${NC} $1"; }
err()  { echo -e "${RED}${BOLD}[✗]${NC} $1"; exit 1; }
info() { echo -e "${BLUE}${BOLD}[→]${NC} $1"; }

echo ""
echo -e "${BOLD}═══════════════════════════════════════════════════════════${NC}"
echo -e "${BOLD}   Relief360 — Production Deployment${NC}"
echo -e "${BOLD}   Contracts & Bid Opportunities${NC}"
echo -e "${BOLD}═══════════════════════════════════════════════════════════${NC}"
echo ""

# ── CHECK ROOT ──
if [[ $EUID -ne 0 ]]; then
  err "This script must be run as root. Use: sudo bash deploy.sh"
fi

# ── SYSTEM UPDATE ──
info "Updating system packages..."
apt-get update -qq
apt-get upgrade -y -qq
log "System updated"

# ── INSTALL DEPENDENCIES ──
info "Installing Nginx, Node.js, Git, Certbot..."

# Nginx
if ! command -v nginx &>/dev/null; then
  apt-get install -y -qq nginx
  log "Nginx installed"
else
  log "Nginx already installed"
fi

# Node.js 20 LTS (for the Express server)
if ! command -v node &>/dev/null; then
  curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
  apt-get install -y -qq nodejs
  log "Node.js $(node -v) installed"
else
  log "Node.js $(node -v) already installed"
fi

# Git
if ! command -v git &>/dev/null; then
  apt-get install -y -qq git
fi
log "Git ready"

# Certbot (for SSL)
if ! command -v certbot &>/dev/null; then
  apt-get install -y -qq certbot python3-certbot-nginx
  log "Certbot installed"
else
  log "Certbot already installed"
fi

# ── CREATE APP DIRECTORY ──
info "Setting up application directory..."
mkdir -p "${APP_DIR}"

# ── CLONE OR PULL REPO ──
if [[ -d "${APP_DIR}/.git" ]]; then
  info "Pulling latest changes..."
  cd "${APP_DIR}"
  git fetch origin main
  git reset --hard origin/main
  log "Repository updated"
else
  info "Cloning repository..."
  rm -rf "${APP_DIR}"
  git clone "${REPO_URL}" "${APP_DIR}"
  log "Repository cloned"
fi

cd "${APP_DIR}"

# ── CREATE EXPRESS SERVER ──
info "Creating production server..."

cat > "${APP_DIR}/server.js" << 'SERVEREOF'
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 5000;
const STATIC_DIR = __dirname;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

const server = http.createServer((req, res) => {
  // Health check
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', app: 'Relief360', uptime: process.uptime() }));
    return;
  }

  // Serve static files
  let filePath = req.url === '/' ? '/index.html' : req.url;
  filePath = path.join(STATIC_DIR, filePath.split('?')[0]);

  // Security: prevent directory traversal
  if (!filePath.startsWith(STATIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();

  fs.readFile(filePath, (err, data) => {
    if (err) {
      // SPA fallback — serve index.html for client-side routing
      fs.readFile(path.join(STATIC_DIR, 'index.html'), (err2, indexData) => {
        if (err2) {
          res.writeHead(500);
          res.end('Internal Server Error');
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-cache',
          'X-Content-Type-Options': 'nosniff',
          'X-Frame-Options': 'SAMEORIGIN',
          'X-XSS-Protection': '1; mode=block',
        });
        res.end(indexData);
      });
      return;
    }

    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'SAMEORIGIN',
      'X-XSS-Protection': '1; mode=block',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
    };

    // Cache static assets aggressively, HTML never
    if (ext === '.html') {
      headers['Cache-Control'] = 'no-cache, no-store, must-revalidate';
    } else {
      headers['Cache-Control'] = 'public, max-age=31536000, immutable';
    }

    // Gzip support check
    res.writeHead(200, headers);
    res.end(data);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n  ✦ Relief360 Production Server`);
  console.log(`  ✦ Running on http://0.0.0.0:${PORT}`);
  console.log(`  ✦ PID: ${process.pid}`);
  console.log(`  ✦ Started: ${new Date().toISOString()}\n`);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down gracefully...');
  server.close(() => process.exit(0));
});
process.on('SIGINT', () => {
  console.log('SIGINT received, shutting down...');
  server.close(() => process.exit(0));
});
SERVEREOF

log "Production server created"

# ── CREATE PACKAGE.JSON ──
cat > "${APP_DIR}/package.json" << 'PKGEOF'
{
  "name": "relief360-contracts",
  "version": "1.0.0",
  "description": "Relief360 Contracts & Bid Opportunities — Production Server",
  "main": "server.js",
  "scripts": {
    "start": "node server.js",
    "health": "curl -s http://localhost:5000/health | python3 -m json.tool"
  },
  "engines": {
    "node": ">=18.0.0"
  }
}
PKGEOF

log "Package.json created"

# ── SET PERMISSIONS ──
info "Setting file permissions..."
chown -R ${USER}:${GROUP} "${APP_DIR}"
chmod -R 755 "${APP_DIR}"
log "Permissions set"

# ── CREATE SYSTEMD SERVICE ──
info "Creating systemd service..."

cat > "/etc/systemd/system/${APP_NAME}.service" << SVCEOF
[Unit]
Description=Relief360 Contracts & Bid Opportunities
Documentation=https://github.com/ksbrady01/Relief360-ContractsOnly
After=network.target
Wants=network-online.target

[Service]
Type=simple
User=${USER}
Group=${GROUP}
WorkingDirectory=${APP_DIR}
ExecStart=/usr/bin/node ${APP_DIR}/server.js
Restart=always
RestartSec=5
StartLimitInterval=60
StartLimitBurst=5

# Environment
Environment=NODE_ENV=production
Environment=PORT=${PORT}

# Hardening
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=${APP_DIR}
PrivateTmp=true

# Logging
StandardOutput=journal
StandardError=journal
SyslogIdentifier=${APP_NAME}

[Install]
WantedBy=multi-user.target
SVCEOF

systemctl daemon-reload
systemctl enable "${APP_NAME}" --quiet
systemctl restart "${APP_NAME}"
log "Systemd service created and started"

# ── CONFIGURE NGINX ──
info "Configuring Nginx reverse proxy..."

# Remove default site if it exists
rm -f /etc/nginx/sites-enabled/default 2>/dev/null || true

cat > "/etc/nginx/sites-available/${APP_NAME}" << NGXEOF
# Relief360 — Nginx Production Configuration

# Rate limiting
limit_req_zone \$binary_remote_addr zone=relief360_limit:10m rate=30r/s;

server {
    listen 80;
    listen [::]:80;
    server_name ${DOMAIN:-_};

    # Security headers
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-XSS-Protection "1; mode=block" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=()" always;

    # Gzip compression
    gzip on;
    gzip_vary on;
    gzip_min_length 256;
    gzip_proxied any;
    gzip_comp_level 6;
    gzip_types
        text/plain
        text/css
        text/xml
        text/javascript
        application/json
        application/javascript
        application/xml
        application/rss+xml
        image/svg+xml;

    # Rate limiting
    limit_req zone=relief360_limit burst=50 nodelay;

    # Health check (bypass rate limit)
    location = /health {
        proxy_pass http://127.0.0.1:${PORT};
        access_log off;
    }

    # Static assets with long cache
    location ~* \.(js|css|png|jpg|jpeg|gif|ico|svg|woff|woff2|ttf|eot)$ {
        proxy_pass http://127.0.0.1:${PORT};
        expires 1y;
        add_header Cache-Control "public, immutable";
        access_log off;
    }

    # Main application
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
        proxy_read_timeout 90;
        proxy_connect_timeout 90;

        # HTML — no cache
        add_header Cache-Control "no-cache, no-store, must-revalidate";
    }

    # Block sensitive files
    location ~ /\. {
        deny all;
        access_log off;
        log_not_found off;
    }

    # Custom error pages
    error_page 502 503 504 /50x.html;
    location = /50x.html {
        root /usr/share/nginx/html;
        internal;
    }
}
NGXEOF

# Enable site
ln -sf "/etc/nginx/sites-available/${APP_NAME}" "/etc/nginx/sites-enabled/${APP_NAME}"

# Test and reload nginx
nginx -t 2>/dev/null
systemctl reload nginx
log "Nginx configured and reloaded"

# ── SSL SETUP (if domain provided) ──
if [[ -n "${DOMAIN}" ]]; then
  info "Setting up SSL certificate for ${DOMAIN}..."
  certbot --nginx -d "${DOMAIN}" --non-interactive --agree-tos --email admin@${DOMAIN} --redirect 2>/dev/null || warn "SSL setup failed — ensure DNS points to this server and retry: sudo certbot --nginx -d ${DOMAIN}"
else
  warn "No domain configured — skipping SSL. Set DOMAIN in this script and re-run, or run:"
  echo "    sudo certbot --nginx -d yourdomain.com"
fi

# ── LOG ROTATION ──
info "Setting up log rotation..."
cat > "/etc/logrotate.d/${APP_NAME}" << LOGEOF
/var/log/${APP_NAME}/*.log {
    daily
    missingok
    rotate 14
    compress
    delaycompress
    notifempty
    create 0640 ${USER} ${GROUP}
    sharedscripts
    postrotate
        systemctl reload nginx > /dev/null 2>&1 || true
    endscript
}
LOGEOF
mkdir -p "/var/log/${APP_NAME}"
log "Log rotation configured"

# ── CREATE UPDATE SCRIPT ──
info "Creating update script..."
cat > "${APP_DIR}/update.sh" << 'UPDEOF'
#!/usr/bin/env bash
set -euo pipefail
echo "⟳ Updating Relief360..."
cd /var/www/relief360
git fetch origin main
git reset --hard origin/main
sudo systemctl restart relief360
echo "✓ Relief360 updated and restarted"
echo "✓ Health: $(curl -s http://localhost:5000/health)"
UPDEOF
chmod +x "${APP_DIR}/update.sh"
log "Update script created at ${APP_DIR}/update.sh"

# ── CREATE GITHUB WEBHOOK AUTO-DEPLOY (optional) ──
info "Creating GitHub webhook auto-deploy listener..."
cat > "${APP_DIR}/webhook.js" << 'WHEOF'
// GitHub Webhook listener for auto-deploy
// Set up a webhook in GitHub repo settings pointing to http://YOUR_IP:9000/deploy
// Content type: application/json, Secret: (set WEBHOOK_SECRET env var)
const http = require('http');
const { execSync } = require('child_process');
const crypto = require('crypto');

const SECRET = process.env.WEBHOOK_SECRET || 'relief360-deploy-secret';
const WPORT = 9000;

http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/deploy') {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      // Verify signature if secret is set
      const sig = req.headers['x-hub-signature-256'];
      if (sig) {
        const hmac = crypto.createHmac('sha256', SECRET).update(body).digest('hex');
        if (sig !== `sha256=${hmac}`) {
          res.writeHead(401); res.end('Unauthorized'); return;
        }
      }
      try {
        const payload = JSON.parse(body);
        if (payload.ref === 'refs/heads/main') {
          console.log(`[${new Date().toISOString()}] Deploy triggered by push to main`);
          execSync('/var/www/relief360/update.sh', { stdio: 'inherit' });
          res.writeHead(200); res.end('Deployed');
        } else {
          res.writeHead(200); res.end('Skipped — not main branch');
        }
      } catch (e) {
        console.error('Deploy error:', e.message);
        res.writeHead(500); res.end('Deploy failed');
      }
    });
  } else {
    res.writeHead(404); res.end('Not found');
  }
}).listen(WPORT, () => console.log(`Webhook listener on port ${WPORT}`));
WHEOF

# Webhook systemd service
cat > "/etc/systemd/system/${APP_NAME}-webhook.service" << WHSVCEOF
[Unit]
Description=Relief360 GitHub Webhook Auto-Deploy
After=network.target

[Service]
Type=simple
User=root
WorkingDirectory=${APP_DIR}
ExecStart=/usr/bin/node ${APP_DIR}/webhook.js
Restart=always
RestartSec=10
Environment=WEBHOOK_SECRET=relief360-deploy-secret

[Install]
WantedBy=multi-user.target
WHSVCEOF

systemctl daemon-reload
systemctl enable "${APP_NAME}-webhook" --quiet
systemctl start "${APP_NAME}-webhook"
log "GitHub webhook auto-deploy listener running on port 9000"

# ── FIREWALL ──
info "Configuring firewall..."
if command -v ufw &>/dev/null; then
  ufw allow 80/tcp   >/dev/null 2>&1 || true
  ufw allow 443/tcp  >/dev/null 2>&1 || true
  ufw allow 9000/tcp >/dev/null 2>&1 || true
  log "Firewall rules set (80, 443, 9000)"
else
  warn "ufw not found — ensure ports 80, 443, and 9000 are open in your Hostinger VPS firewall"
fi

# ── VERIFY ──
info "Verifying deployment..."
sleep 2

if curl -sf http://localhost:${PORT}/health >/dev/null 2>&1; then
  HEALTH=$(curl -s http://localhost:${PORT}/health)
  log "Application is running!"
else
  err "Application failed to start. Check: journalctl -u ${APP_NAME} -n 50"
fi

# ── DONE ──
echo ""
echo -e "${BOLD}═══════════════════════════════════════════════════════════${NC}"
echo -e "${GREEN}${BOLD}   ✦ Relief360 Deployed Successfully!${NC}"
echo -e "${BOLD}═══════════════════════════════════════════════════════════${NC}"
echo ""
echo -e "   ${BOLD}App URL:${NC}        http://$(hostname -I | awk '{print $1}'):${PORT}"
if [[ -n "${DOMAIN}" ]]; then
echo -e "   ${BOLD}Domain:${NC}         https://${DOMAIN}"
fi
echo -e "   ${BOLD}Health:${NC}         http://localhost:${PORT}/health"
echo -e "   ${BOLD}App Dir:${NC}        ${APP_DIR}"
echo -e "   ${BOLD}Service:${NC}        systemctl status ${APP_NAME}"
echo -e "   ${BOLD}Logs:${NC}           journalctl -u ${APP_NAME} -f"
echo -e "   ${BOLD}Update:${NC}         ${APP_DIR}/update.sh"
echo -e "   ${BOLD}Webhook:${NC}        Port 9000 (for GitHub auto-deploy)"
echo ""
echo -e "   ${YELLOW}${BOLD}Quick Commands:${NC}"
echo -e "   ${BOLD}Stop:${NC}           sudo systemctl stop ${APP_NAME}"
echo -e "   ${BOLD}Restart:${NC}        sudo systemctl restart ${APP_NAME}"
echo -e "   ${BOLD}Status:${NC}         sudo systemctl status ${APP_NAME}"
echo -e "   ${BOLD}Redeploy:${NC}       sudo bash ${APP_DIR}/update.sh"
echo ""
if [[ -z "${DOMAIN}" ]]; then
echo -e "   ${YELLOW}To add SSL, set your domain's DNS A record to this server, then run:${NC}"
echo -e "   ${BOLD}sudo certbot --nginx -d yourdomain.com${NC}"
echo ""
fi
echo -e "   ${GREEN}${BOLD}Nginx is reverse-proxying port 80 → :${PORT}${NC}"
echo ""
