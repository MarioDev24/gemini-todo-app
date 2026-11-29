#!/usr/bin/env bash
set -euo pipefail

# Script de despliegue automatizado para Ubuntu 22.04 / 24.04 LTS
# Uso: sudo bash deploy/setup-ubuntu.sh [dominio_o_ip]

DOMAIN="${1:-_}"
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB_NAME="${DB_NAME:-todo_multiusuario}"
DB_USER="${DB_USER:-todo_user}"
DB_PASSWORD="${DB_PASSWORD:-$(openssl rand -hex 16)}"
JWT_SECRET="${JWT_SECRET:-$(openssl rand -hex 32)}"

echo "==> [1/6] Verificando dependencias del sistema (MySQL, Nginx, Node.js, PM2)..."
if ! command -v node >/dev/null 2>&1; then
  echo "Instalando Node.js 22 LTS..."
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

if ! command -v mysql >/dev/null 2>&1; then
  echo "Instalando MySQL Server..."
  apt-get update
  apt-get install -y mysql-server
  systemctl enable --now mysql
fi

if ! command -v nginx >/dev/null 2>&1; then
  echo "Instalando Nginx..."
  apt-get update
  apt-get install -y nginx
  systemctl enable --now nginx
fi

if ! command -v pm2 >/dev/null 2>&1; then
  echo "Instalando PM2 globalmente..."
  npm install -g pm2
fi

echo "==> [2/6] Configurando base de datos y usuario MySQL..."
mysql <<SQL
CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS '${DB_USER}'@'127.0.0.1' IDENTIFIED BY '${DB_PASSWORD}';
CREATE USER IF NOT EXISTS '${DB_USER}'@'localhost' IDENTIFIED BY '${DB_PASSWORD}';
GRANT ALL PRIVILEGES ON \`${DB_NAME}\`.* TO '${DB_USER}'@'127.0.0.1';
GRANT ALL PRIVILEGES ON \`${DB_NAME}\`.* TO '${DB_USER}'@'localhost';
FLUSH PRIVILEGES;
SQL

echo "==> [3/6] Generando archivo .env de producción..."
if [[ ! -f "${APP_DIR}/.env" ]]; then
  cat > "${APP_DIR}/.env" <<EOF
NODE_ENV=production
PORT=3000
HOST=127.0.0.1
JWT_SECRET=${JWT_SECRET}
JWT_EXPIRES_IN=7d
COOKIE_SECURE=false
TRUST_PROXY=true
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=${DB_USER}
DB_PASSWORD=${DB_PASSWORD}
DB_NAME=${DB_NAME}
DB_CONNECTION_LIMIT=10
EOF
  chmod 600 "${APP_DIR}/.env"
  echo "Archivo .env creado. (Si activas HTTPS con Certbot, cambia COOKIE_SECURE=true)."
else
  echo "Archivo .env ya existe; se conserva sin sobrescribir."
fi

echo "==> [4/6] Instalando dependencias Node.js e inicializando tablas MySQL..."
cd "${APP_DIR}"
mkdir -p logs
npm ci --omit=dev
npm run db:init

echo "==> [5/6] Iniciando aplicación con PM2..."
pm2 startOrReload ecosystem.config.cjs --env production
pm2 save
pm2 startup systemd -u "${SUDO_USER:-root}" --hp "$(eval echo ~${SUDO_USER:-root})" || true

echo "==> [6/6] Configurando proxy inverso Nginx..."
sed "s/tu-dominio.com www.tu-dominio.com/${DOMAIN}/g" "${APP_DIR}/deploy/nginx.conf" > /etc/nginx/sites-available/gemini-todo-app
ln -sf /etc/nginx/sites-available/gemini-todo-app /etc/nginx/sites-enabled/gemini-todo-app
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl reload nginx

echo ""
echo "Despliegue completado."
echo "Comprueba el estado con: curl -s http://127.0.0.1:3000/api/health"
echo "Para activar HTTPS con Let's Encrypt: sudo apt install certbot python3-certbot-nginx && sudo certbot --nginx -d ${DOMAIN}"
