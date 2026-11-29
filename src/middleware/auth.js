import jwt from 'jsonwebtoken';
import { query } from '../config/db.js';

const COOKIE_NAME = 'todo_session';

function getJwtSecret() {
  return process.env.JWT_SECRET || 'dev_secret_change_in_production_min_32_chars';
}

export function signSessionToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      username: user.username,
      role: user.role,
    },
    getJwtSecret(),
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );
}

export function setSessionCookie(res, token) {
  const isSecure =
    process.env.COOKIE_SECURE === 'true' ||
    (process.env.NODE_ENV === 'production' && process.env.COOKIE_SECURE !== 'false');

  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecure,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

export function clearSessionCookie(res) {
  res.clearCookie(COOKIE_NAME, { path: '/' });
}

export async function requireAuth(req, res, next) {
  try {
    let token = req.cookies?.[COOKIE_NAME];
    if (!token && req.headers.authorization?.startsWith('Bearer ')) {
      token = req.headers.authorization.slice(7);
    }

    if (!token) {
      return res.status(401).json({ error: 'Sesión no iniciada. Inicia sesión para continuar.' });
    }

    const payload = jwt.verify(token, getJwtSecret());
    const users = await query(
      'SELECT id, username, full_name, email, role, avatar_color, last_login_at, created_at FROM users WHERE id = ?',
      [payload.sub]
    );

    if (users.length === 0) {
      clearSessionCookie(res);
      return res.status(401).json({ error: 'Usuario no encontrado o sesión inválida.' });
    }

    req.user = users[0];
    return next();
  } catch {
    clearSessionCookie(res);
    return res.status(401).json({ error: 'Token inválido o expirado.' });
  }
}
