import { Router } from 'express';
import { query } from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const scope = String(req.query.scope || 'team');
    const limit = Math.min(100, Math.max(10, parseInt(req.query.limit || '40', 10) || 40));

    const whereClause = scope === 'mine' ? 'WHERE l.user_id = ?' : '';
    const params = scope === 'mine' ? [req.user.id] : [];

    const logs = await query(
      `SELECT l.id, l.user_id, l.action, l.entity_type, l.entity_id, l.details, l.ip_address, l.created_at,
              u.username, u.full_name, u.avatar_color
       FROM activity_logs l
       LEFT JOIN users u ON u.id = l.user_id
       ${whereClause}
       ORDER BY l.created_at DESC
       LIMIT ${limit}`,
      params
    );

    const parsed = logs.map((row) => ({
      ...row,
      details: typeof row.details === 'string' ? JSON.parse(row.details) : row.details,
    }));

    return res.json({ logs: parsed });
  } catch (err) {
    return next(err);
  }
});

export default router;
