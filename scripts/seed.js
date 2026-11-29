import bcrypt from 'bcryptjs';
import pool from '../src/config/db.js';

async function seed() {
  const passwordHash = await bcrypt.hash('Demo1234!', 10);

  const demoUsers = [
    ['ana', 'Ana García', 'ana@ejemplo.com', 'admin', '#2563eb'],
    ['carlos', 'Carlos Méndez', 'carlos@ejemplo.com', 'user', '#059669'],
    ['lucia', 'Lucía Torres', 'lucia@ejemplo.com', 'user', '#7c3aed'],
  ];

  for (const [username, fullName, email, role, color] of demoUsers) {
    await pool.execute(
      `INSERT IGNORE INTO users (username, full_name, email, password_hash, role, avatar_color)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [username, fullName, email, passwordHash, role, color]
    );
  }

  const [users] = await pool.execute(
    'SELECT id, username FROM users WHERE username IN (?, ?, ?)',
    ['ana', 'carlos', 'lucia']
  );
  const byUsername = Object.fromEntries(users.map((u) => [u.username, u.id]));

  const [existingTasks] = await pool.execute('SELECT COUNT(*) AS count FROM tasks');
  if (existingTasks[0].count === 0 && byUsername.ana && byUsername.carlos && byUsername.lucia) {
    const [t1] = await pool.execute(
      `INSERT INTO tasks (title, description, status, priority, due_date, created_by, assigned_to)
       VALUES (?, ?, 'in_progress', 'high', DATE_ADD(CURDATE(), INTERVAL 3 DAY), ?, ?)`,
      [
        'Preparar despliegue en Ubuntu',
        'Configurar Nginx como proxy inverso, MySQL y PM2 para el entorno de producción.',
        byUsername.ana,
        byUsername.carlos,
      ]
    );

    await pool.execute(
      `INSERT INTO subtasks (task_id, title, is_completed, position, completed_by, completed_at) VALUES
       (?, 'Crear usuario y base de datos en MySQL', 1, 1, ?, NOW()),
       (?, 'Configurar variables de entorno (.env)', 1, 2, ?, NOW()),
       (?, 'Configurar bloque server de Nginx', 0, 3, NULL, NULL),
       (?, 'Activar certificado SSL con Certbot', 0, 4, NULL, NULL)`,
      [t1.insertId, byUsername.carlos, t1.insertId, byUsername.carlos, t1.insertId, t1.insertId]
    );

    await pool.execute(
      `INSERT INTO task_delegations (task_id, from_user_id, to_user_id, note)
       VALUES (?, ?, ?, ?)`,
      [t1.insertId, byUsername.ana, byUsername.carlos, 'Te delego el despliegue en el servidor de staging.']
    );

    const [t2] = await pool.execute(
      `INSERT INTO tasks (title, description, status, priority, due_date, created_by, assigned_to, completed_at)
       VALUES (?, ?, 'completed', 'medium', CURDATE(), ?, ?, NOW())`,
      [
        'Revisión de seguridad de autenticación',
        'Validar cookies HttpOnly, expiración de JWT y hash bcrypt.',
        byUsername.lucia,
        byUsername.lucia,
      ]
    );

    await pool.execute(
      `INSERT INTO subtasks (task_id, title, is_completed, position, completed_by, completed_at) VALUES
       (?, 'Verificar hash de contraseñas con bcrypt', 1, 1, ?, NOW()),
       (?, 'Probar límite de intentos en login', 1, 2, ?, NOW())`,
      [t2.insertId, byUsername.lucia, t2.insertId, byUsername.lucia]
    );

    await pool.execute(
      `INSERT INTO activity_logs (user_id, action, entity_type, entity_id, details)
       VALUES (?, 'TASK_DELEGATE', 'task', ?, JSON_OBJECT('to_username', 'carlos', 'note', 'Despliegue en staging'))`,
      [byUsername.ana, t1.insertId]
    );
  }

  console.log('Datos de demostración cargados. Usuarios: ana, carlos, lucia (clave: Demo1234!)');
  await pool.end();
}

seed().catch((err) => {
  console.error('Error al cargar datos de prueba:', err.message);
  process.exit(1);
});
