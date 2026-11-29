import dotenv from 'dotenv';
import { createApp } from './app.js';
import pool from './config/db.js';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

const app = createApp();
const server = app.listen(PORT, HOST, () => {
  console.log(`TaskFlow ToDo escuchando en http://${HOST}:${PORT} (${process.env.NODE_ENV || 'development'})`);
});

function shutdown(signal) {
  console.log(`Recibida señal ${signal}. Cerrando servidor ordenadamente...`);
  server.close(async () => {
    try {
      await pool.end();
      console.log('Conexiones MySQL cerradas.');
    } finally {
      process.exit(0);
    }
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
