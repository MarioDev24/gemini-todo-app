#!/usr/bin/env bash
set -euo pipefail

echo "==> [1/2] Creando base de datos y usuario MySQL..."
mysql -e "
CREATE DATABASE IF NOT EXISTS todo_multiusuario CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'todo_user'@'127.0.0.1' IDENTIFIED BY 'TodoDeploy_3033df8208235c86';
ALTER USER 'todo_user'@'127.0.0.1' IDENTIFIED BY 'TodoDeploy_3033df8208235c86';
GRANT ALL PRIVILEGES ON todo_multiusuario.* TO 'todo_user'@'127.0.0.1';
FLUSH PRIVILEGES;
"

echo "==> [2/2] Configurando proxy inverso Nginx en el puerto 8088..."
cat > /etc/nginx/sites-available/gemini-todo-app-test <<'EOF'
server {
    listen 8088;
    server_name localhost;
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
EOF

ln -sf /etc/nginx/sites-available/gemini-todo-app-test /etc/nginx/sites-enabled/gemini-todo-app-test
nginx -t
systemctl reload nginx

echo ""
echo "Listo: MySQL y Nginx (puerto 8088) configurados correctamente."
