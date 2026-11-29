# Precaución al usar este código generado por AI
# Usado para ejercicio de despligue de apps

# TaskFlow — ToDo Multiusuario (Node.js + Express + MySQL)

Aplicación web colaborativa de gestión de tareas diseñada para desplegarse en un servidor **Ubuntu Linux**.

## Características principales

- **Multiusuario con autenticación y logging de actividad**:
  - Registro e inicio de sesión con contraseñas cifradas (`bcryptjs`) y sesiones mediante JWT en cookies `HttpOnly`.
  - Registro persistente en MySQL (`activity_logs`) de inicios/cierres de sesión, intentos fallidos, creación/edición/eliminación de tareas, cambios en subtareas y delegaciones, consultable desde la interfaz.
- **Control granular de subtareas y porcentaje de realización**:
  - Cada tarea calcula automáticamente su porcentaje de avance (`completed_subtasks / total_subtasks * 100`) y el recuento de subtareas completadas.
  - Cuando todas las subtareas están marcadas, la tarea pasa automáticamente a estado `completed`.
  - Dashboard superior con porcentaje global de realización, tareas completadas, asignadas y delegadas.
- **Delegación entre usuarios**:
  - Permite delegar cualquier tarea a otro usuario registrado con nota explicativa y guarda el historial completo en `task_delegations`.
- **Persistencia en MySQL 8+**:
  - Esquema relacional normalizado en `database/schema.sql`.

---

## Estructura del proyecto

```text
gemini-todo-app/
├── database/schema.sql        # Esquema MySQL completo
├── deploy/
│   ├── nginx.conf             # Proxy inverso Nginx
│   ├── setup-ubuntu.sh        # Script automatizado de deploy en Ubuntu
│   └── todo-app.service       # Unidad systemd alternativa a PM2
├── public/                    # Interfaz SPA (HTML5, CSS3, ES Modules)
├── scripts/
│   ├── init-db.js             # Inicializa las tablas en MySQL
│   └── seed.js                # Carga usuarios y tareas de demostración
├── src/
│   ├── config/db.js           # Pool de conexiones mysql2
│   ├── middleware/auth.js     # Validación JWT y cookies HttpOnly
│   ├── routes/                # auth.js, tasks.js, logs.js
│   ├── services/auditService.js
│   ├── utils/progress.js      # Lógica de porcentaje y métricas
│   ├── app.js                 # Configuración Express
│   └── server.js              # Arranque HTTP y apagado limpio
├── tests/progress.test.js     # Pruebas unitarias y de rutas
├── ecosystem.config.cjs       # Configuración de PM2
└── .env.example               # Plantilla de variables de entorno
```

---

## Metodología de despliegue en Ubuntu Linux (Node.js + PM2 + Nginx + MySQL)

La metodología recomendada para producción en Ubuntu 22.04/24.04 LTS consiste en ejecutar Node.js detrás de **Nginx** como proxy inverso y gestionar el proceso con **PM2** (o alternativamente `systemd`).

### Opción A: Despliegue automatizado con script

```bash
sudo chmod +x deploy/setup-ubuntu.sh
sudo bash deploy/setup-ubuntu.sh tu-dominio.com
```

### Opción B: Despliegue paso a paso

1. **Instalar Node.js 22 LTS, MySQL Server y Nginx**:
   ```bash
   sudo apt update
   sudo apt install -y mysql-server nginx curl
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
   sudo apt install -y nodejs
   sudo npm install -g pm2
   ```

2. **Crear base de datos y usuario MySQL**:
   ```bash
   sudo mysql -e "
     CREATE DATABASE IF NOT EXISTS todo_multiusuario CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
     CREATE USER IF NOT EXISTS 'todo_user'@'127.0.0.1' IDENTIFIED BY 'TU_CLAVE_SEGURA';
     GRANT ALL PRIVILEGES ON todo_multiusuario.* TO 'todo_user'@'127.0.0.1';
     FLUSH PRIVILEGES;
   "
   ```

3. **Configurar variables de entorno e instalar dependencias**:
   ```bash
   cp .env.example .env
   nano .env   # Configura DB_PASSWORD, JWT_SECRET y NODE_ENV=production
   npm ci --omit=dev
   npm run db:init
   # Opcional: cargar 3 usuarios demo (ana, carlos, lucia / Demo1234!)
   npm run db:seed
   ```

4. **Ejecutar con PM2 y habilitar inicio automático tras reinicio**:
   ```bash
   mkdir -p logs
   pm2 start ecosystem.config.cjs --env production
   pm2 save
   pm2 startup
   ```
   *(Alternativa sin PM2: copia `deploy/todo-app.service` a `/etc/systemd/system/`, ajusta las rutas y ejecuta `sudo systemctl enable --now gemini-todo-app`.)*

5. **Configurar Nginx como proxy inverso y activar HTTPS**:
   ```bash
   sudo cp deploy/nginx.conf /etc/nginx/sites-available/gemini-todo-app
   sudo nano /etc/nginx/sites-available/gemini-todo-app   # Ajusta server_name
   sudo ln -s /etc/nginx/sites-available/gemini-todo-app /etc/nginx/sites-enabled/
   sudo nginx -t && sudo systemctl reload nginx
   ```
   Para TLS/HTTPS gratuito con Let's Encrypt:
   ```bash
   sudo apt install -y certbot python3-certbot-nginx
   sudo certbot --nginx -d tu-dominio.com
   ```
   Tras activar HTTPS, establece `COOKIE_SECURE=true` en `.env` y recarga con `pm2 reload gemini-todo-app --update-env`.

6. **Verificar salud del servicio**:
   ```bash
   curl -s http://127.0.0.1:3000/api/health
   ```
