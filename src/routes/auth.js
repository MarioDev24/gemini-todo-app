import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { query } from '../config/db.js';
import {
  clearSessionCookie,
  requireAuth,
  setSessionCookie,
  signSessionToken,
} from '../middleware/auth.js';
import { getClientIp, logActivity } from '../services/auditService.js';
import { pickAvatarColor } from '../utils/progress.js';

const router = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiados intentos de autenticación. Inténtalo de nuevo en unos minutos.' },
});

router.post('/register', authLimiter, async (req, res, next) => {
  try {
    const fullName = String(req.body.full_name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const rawUsername = String(req.body.username || '').trim().toLowerCase();

    if (!fullName || fullName.length < 2 || fullName.length > 120) {
      return res.status(400).json({ error: 'Introduce un nombre completo válido (2 a 120 caracteres).' });
    }

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Introduce una dirección de correo electrónico válida.' });
    }

    if (password.length < 8) {
      return res.status(400).json({ error: 'La contraseña debe tener al menos 8 caracteres.' });
    }

    const baseUsername = (rawUsername || email.split('@')[0])
      .replace(/[^a-z0-9._-]/g, '')
      .slice(0, 40) || 'usuario';

    const existing = await query(
      'SELECT id, email, username FROM users WHERE email = ? OR username = ?',
      [email, baseUsername]
    );

    if (existing.some((u) => u.email === email)) {
      return res.status(409).json({ error: 'Ya existe una cuenta registrada con ese correo electrónico.' });
    }

    let finalUsername = baseUsername;
    if (existing.some((u) => u.username === finalUsername)) {
      finalUsername = `${baseUsername.slice(0, 34)}_${Math.floor(1000 + Math.random() * 9000)}`;
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const avatarColor = pickAvatarColor(email);

    const result = await query(
      `INSERT INTO users (username, full_name, email, password_hash, role, avatar_color, last_login_at)
       VALUES (?, ?, ?, ?, 'user', ?, NOW())`,
      [finalUsername, fullName, email, passwordHash, avatarColor]
    );

    const user = {
      id: result.insertId,
      username: finalUsername,
      full_name: fullName,
      email,
      role: 'user',
      avatar_color: avatarColor,
    };

    const token = signSessionToken(user);
    setSessionCookie(res, token);

    await logActivity({
      userId: user.id,
      action: 'REGISTER',
      entityType: 'user',
      entityId: user.id,
      details: { username: user.username, email: user.email },
      ipAddress: getClientIp(req),
    });

    return res.status(201).json({ user });
  } catch (err) {
    return next(err);
  }
});

router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const identifier = String(req.body.email || req.body.identifier || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (!identifier || !password) {
      return res.status(400).json({ error: 'Debes indicar tu correo/usuario y contraseña.' });
    }

    const users = await query(
      `SELECT id, username, full_name, email, password_hash, role, avatar_color
       FROM users
       WHERE email = ? OR username = ?
       LIMIT 1`,
      [identifier, identifier]
    );

    if (users.length === 0) {
      await logActivity({
        userId: null,
        action: 'LOGIN_FAILED',
        entityType: 'user',
        details: { identifier },
        ipAddress: getClientIp(req),
      });
      return res.status(401).json({ error: 'Credenciales incorrectas.' });
    }

    const record = users[0];
    const valid = await bcrypt.compare(password, record.password_hash);

    if (!valid) {
      await logActivity({
        userId: record.id,
        action: 'LOGIN_FAILED',
        entityType: 'user',
        entityId: record.id,
        details: { identifier },
        ipAddress: getClientIp(req),
      });
      return res.status(401).json({ error: 'Credenciales incorrectas.' });
    }

    await query('UPDATE users SET last_login_at = NOW() WHERE id = ?', [record.id]);

    const user = {
      id: record.id,
      username: record.username,
      full_name: record.full_name,
      email: record.email,
      role: record.role,
      avatar_color: record.avatar_color,
    };

    const token = signSessionToken(user);
    setSessionCookie(res, token);

    await logActivity({
      userId: user.id,
      action: 'LOGIN',
      entityType: 'user',
      entityId: user.id,
      details: { username: user.username },
      ipAddress: getClientIp(req),
    });

    return res.json({ user });
  } catch (err) {
    return next(err);
  }
});

router.post('/logout', requireAuth, async (req, res) => {
  await logActivity({
    userId: req.user.id,
    action: 'LOGOUT',
    entityType: 'user',
    entityId: req.user.id,
    details: { username: req.user.username },
    ipAddress: getClientIp(req),
  });
  clearSessionCookie(res);
  return res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  return res.json({ user: req.user });
});

router.get('/users', requireAuth, async (_req, res, next) => {
  try {
    const users = await query(
      `SELECT id, username, full_name, email, role, avatar_color, last_login_at
       FROM users
       ORDER BY full_name ASC`
    );
    return res.json({ users });
  } catch (err) {
    return next(err);
  }
});

export default router;
