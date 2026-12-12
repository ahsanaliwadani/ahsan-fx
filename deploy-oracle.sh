#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Ahsan FX - Complete Oracle Cloud (Ubuntu ARM/x86) Production Deployment Script
# Clones/updates GitHub repo, builds Vite+Express app, configures PM2 + Nginx,
# opens Oracle Cloud iptables + UFW firewall rules, and serves on Public IP.
# ==============================================================================

APP_NAME="${APP_NAME:-ahsan-fx}"
APP_DIR="${APP_DIR:-/opt/ahsan-fx}"
APP_PORT="${APP_PORT:-3000}"
REPO_URL="${REPO_URL:-}"
BRANCH="${BRANCH:-main}"
PUBLIC_IP="${PUBLIC_IP:-}"
GEMINI_API_KEY="${GEMINI_API_KEY:-}"
TWELVE_DATA_API_KEY="${TWELVE_DATA_API_KEY:-}"

if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
  echo "Please run with sudo: sudo ./deploy-oracle.sh"
  exit 1
fi

log() {
  echo "[deploy-oracle] $*"
}

detect_public_ip() {
  local ip=""
  for url in \
    "https://api.ipify.org" \
    "https://ifconfig.me/ip" \
    "https://icanhazip.com" \
    "https://checkip.amazonaws.com"; do
    ip="$(curl -fsSL --max-time 5 "$url" 2>/dev/null | tr -d '[:space:]' || true)"
    if [[ "$ip" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
      echo "$ip"
      return 0
    fi
  done
  ip="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
  echo "${ip:-127.0.0.1}"
}

log "1/7 Installing OS dependencies (curl, git, nginx, firewall tools)..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y curl git ca-certificates gnupg build-essential nginx ufw iptables-persistent

if ! command -v node >/dev/null 2>&1 || [[ "$(node -v | sed 's/^v//' | cut -d. -f1)" -lt 20 ]]; then
  log "2/7 Installing Node.js 22 LTS..."
  mkdir -p /etc/apt/keyrings
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
  echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main" > /etc/apt/sources.list.d/nodesource.list
  apt-get update -y
  apt-get install -y nodejs
else
  log "2/7 Node.js $(node -v) already installed."
fi

if ! command -v pm2 >/dev/null 2>&1; then
  log "Installing PM2 process manager..."
  npm install -g pm2
fi

if [[ -z "$PUBLIC_IP" ]]; then
  PUBLIC_IP="$(detect_public_ip)"
fi
APP_URL="http://${PUBLIC_IP}"
log "Detected Public IP URL: ${APP_URL}"

log "3/7 Syncing application source to ${APP_DIR}..."
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [[ -n "$REPO_URL" ]]; then
  if [[ -d "${APP_DIR}/.git" ]]; then
    cd "$APP_DIR"
    git fetch --all --prune
    git checkout "$BRANCH"
    git reset --hard "origin/${BRANCH}"
  else
    rm -rf "$APP_DIR"
    git clone --branch "$BRANCH" "$REPO_URL" "$APP_DIR"
    cd "$APP_DIR"
  fi
elif [[ -f "${SCRIPT_DIR}/package.json" ]]; then
  if [[ "$SCRIPT_DIR" != "$APP_DIR" ]]; then
    mkdir -p "$APP_DIR"
    cp -a "${SCRIPT_DIR}/." "$APP_DIR/"
  fi
  cd "$APP_DIR"
  if [[ -d ".git" ]]; then
    git pull --ff-only || true
  fi
else
  echo "ERROR: Set REPO_URL=https://github.com/<user>/<repo>.git or run inside the cloned repo directory."
  exit 1
fi

log "4/7 Writing production .env configuration..."
if [[ -f "${APP_DIR}/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "${APP_DIR}/.env" || true
  set +a
fi

cat > "${APP_DIR}/.env" <<EOF
NODE_ENV=production
PORT=${APP_PORT}
APP_URL=${APP_URL}
GEMINI_API_KEY=${GEMINI_API_KEY}
TWELVE_DATA_API_KEY=${TWELVE_DATA_API_KEY}
EOF
chmod 600 "${APP_DIR}/.env"

log "5/7 Installing npm dependencies and building production bundle..."
cd "$APP_DIR"
npm install --include=dev
npm run build

log "6/7 Configuring PM2 service (${APP_NAME})..."
cat > "${APP_DIR}/ecosystem.config.cjs" <<EOF
module.exports = {
  apps: [
    {
      name: '${APP_NAME}',
      cwd: '${APP_DIR}',
      script: 'npx',
      args: 'tsx server.ts',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '512M',
      env: {
        NODE_ENV: 'production',
        PORT: '${APP_PORT}',
        APP_URL: '${APP_URL}'
      }
    }
  ]
};
EOF

pm2 delete "$APP_NAME" >/dev/null 2>&1 || true
pm2 start "${APP_DIR}/ecosystem.config.cjs"
pm2 save
pm2 startup systemd -u root --hp /root >/dev/null 2>&1 || true

log "7/7 Configuring Nginx reverse proxy & Oracle Cloud firewall..."
cat > "/etc/nginx/sites-available/${APP_NAME}" <<EOF
server {
    listen 80 default_server;
    listen [::]:80 default_server;
    server_name ${PUBLIC_IP} _;

    gzip on;
    gzip_types text/plain text/css application/json application/javascript text/xml application/xml application/xml+rss text/javascript;

    client_max_body_size 10M;

    location / {
        proxy_pass http://127.0.0.1:${APP_PORT};
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 120s;
        proxy_send_timeout 120s;
    }
}
EOF

rm -f /etc/nginx/sites-enabled/default
ln -sf "/etc/nginx/sites-available/${APP_NAME}" "/etc/nginx/sites-enabled/${APP_NAME}"
nginx -t
systemctl enable nginx
systemctl restart nginx

# Open Oracle Cloud Ubuntu iptables (Oracle images ship with a REJECT rule blocking port 80 by default)
for port in 80 443; do
  if ! iptables -C INPUT -p tcp -m state --state NEW -m tcp --dport "$port" -j ACCEPT >/dev/null 2>&1; then
    iptables -I INPUT 1 -p tcp -m state --state NEW -m tcp --dport "$port" -j ACCEPT
  fi
done
netfilter-persistent save >/dev/null 2>&1 || iptables-save > /etc/iptables/rules.v4 || true

ufw allow 22/tcp >/dev/null 2>&1 || true
ufw allow 80/tcp >/dev/null 2>&1 || true
ufw allow 443/tcp >/dev/null 2>&1 || true
if ufw status | grep -q "Status: active"; then
  ufw reload >/dev/null 2>&1 || true
fi

sleep 2
log "Verifying backend and Nginx health..."
curl -fsS "http://127.0.0.1:${APP_PORT}/api/health" && echo ""
curl -fsS "http://127.0.0.1/api/health" && echo ""

echo ""
echo "=================================================================="
echo "  DEPLOYMENT COMPLETE!"
echo "  Public URL : ${APP_URL}"
echo "  Health API : ${APP_URL}/api/health"
echo "  App Folder : ${APP_DIR}"
echo "  PM2 Status : pm2 status"
echo "  App Logs   : pm2 logs ${APP_NAME}"
echo "------------------------------------------------------------------"
echo "  IMPORTANT (Oracle Cloud Console):"
echo "  Ensure your VCN Subnet Security List allows Ingress TCP Port 80"
echo "  from Source CIDR 0.0.0.0/0 so external browsers can connect."
echo "=================================================================="
