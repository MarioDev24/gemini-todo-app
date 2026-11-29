import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const schemaPath = path.resolve(__dirname, '../database/schema.sql');

async function initDatabase() {
  const dbName = process.env.DB_NAME || 'todo_multiusuario';
  const rawSql = await fs.readFile(schemaPath, 'utf8');
  const sql = rawSql.replace(/todo_multiusuario/g, dbName);

  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'todo_user',
    password: process.env.DB_PASSWORD || '',
    multipleStatements: true,
  });

  try {
    await connection.query(sql);
    console.log(`Base de datos "${dbName}" inicializada correctamente.`);
  } finally {
    await connection.end();
  }
}

initDatabase().catch((err) => {
  console.error('Error al inicializar la base de datos:', err.message);
  process.exit(1);
});
