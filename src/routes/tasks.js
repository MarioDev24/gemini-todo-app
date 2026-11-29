import { Router } from 'express';
import { query, withTransaction } from '../config/db.js';
import { requireAuth } from '../middleware/auth.js';
import { getClientIp, logActivity } from '../services/auditService.js';
import {
  calculateDashboardStats,
  calculateTaskProgress,
  deriveTaskStatusFromSubtasks,
} from '../utils/progress.js';

const router = Router();
router.use(requireAuth);

const VALID_PRIORITIES = new Set(['low', 'medium', 'high']);
const VALID_STATUSES = new Set(['pending', 'in_progress', 'completed']);

async function getEnrichedTaskById(taskId) {
  const rows = await query(
    `SELECT
       t.id, t.title, t.description, t.status, t.priority,
       DATE_FORMAT(t.due_date, '%Y-%m-%d') AS due_date,
       t.created_by, t.assigned_to, t.completed_at, t.created_at, t.updated_at,
       c.username AS creator_username, c.full_name AS creator_name, c.avatar_color AS creator_color,
       a.username AS assignee_username, a.full_name AS assignee_name, a.avatar_color AS assignee_color,
       (SELECT COUNT(*) FROM task_delegations d WHERE d.task_id = t.id) AS delegation_count
     FROM tasks t
     INNER JOIN users c ON c.id = t.created_by
     INNER JOIN users a ON a.id = t.assigned_to
     WHERE t.id = ?`,
    [taskId]
  );

  if (rows.length === 0) return null;

  const subtasks = await query(
    `SELECT s.id, s.task_id, s.title, s.is_completed, s.position, s.completed_by, s.completed_at, s.created_at,
            u.full_name AS completed_by_name
     FROM subtasks s
     LEFT JOIN users u ON u.id = s.completed_by
     WHERE s.task_id = ?
     ORDER BY s.position ASC, s.id ASC`,
    [taskId]
  );

  const normalizedSubtasks = subtasks.map((s) => ({
    ...s,
    is_completed: Boolean(s.is_completed),
  }));

  const totalSubtasks = normalizedSubtasks.length;
  const completedSubtasks = normalizedSubtasks.filter((s) => s.is_completed).length;

  return {
    ...rows[0],
    subtasks: normalizedSubtasks,
    total_subtasks: totalSubtasks,
    completed_subtasks: completedSubtasks,
    progress_pct: calculateTaskProgress(totalSubtasks, completedSubtasks, rows[0].status),
  };
}

async function syncParentTaskFromSubtasks(conn, taskId) {
  const [taskRows] = await conn.execute('SELECT status FROM tasks WHERE id = ? FOR UPDATE', [taskId]);
  if (taskRows.length === 0) return;

  const [counts] = await conn.execute(
    `SELECT COUNT(*) AS total, SUM(CASE WHEN is_completed = 1 THEN 1 ELSE 0 END) AS completed
     FROM subtasks WHERE task_id = ?`,
    [taskId]
  );

  const total = Number(counts[0].total) || 0;
  const completed = Number(counts[0].completed) || 0;
  const nextStatus = deriveTaskStatusFromSubtasks(total, completed, taskRows[0].status);

  await conn.execute(
    `UPDATE tasks
     SET status = ?,
         completed_at = CASE WHEN ? = 'completed' THEN COALESCE(completed_at, NOW()) ELSE NULL END
     WHERE id = ?`,
    [nextStatus, nextStatus, taskId]
  );
}

router.get('/', async (req, res, next) => {
  try {
    const filter = String(req.query.filter || 'all');
    const priority = String(req.query.priority || '');
    const search = String(req.query.search || '').trim().toLowerCase();

    const taskRows = await query(
      `SELECT
         t.id, t.title, t.description, t.status, t.priority,
         DATE_FORMAT(t.due_date, '%Y-%m-%d') AS due_date,
         t.created_by, t.assigned_to, t.completed_at, t.created_at, t.updated_at,
         c.username AS creator_username, c.full_name AS creator_name, c.avatar_color AS creator_color,
         a.username AS assignee_username, a.full_name AS assignee_name, a.avatar_color AS assignee_color,
         (SELECT COUNT(*) FROM task_delegations d WHERE d.task_id = t.id) AS delegation_count
       FROM tasks t
       INNER JOIN users c ON c.id = t.created_by
       INNER JOIN users a ON a.id = t.assigned_to
       ORDER BY
         CASE t.status WHEN 'completed' THEN 1 ELSE 0 END ASC,
         FIELD(t.priority, 'high', 'medium', 'low') ASC,
         t.updated_at DESC`
    );

    const subtaskRows = await query(
      `SELECT s.id, s.task_id, s.title, s.is_completed, s.position, s.completed_by, s.completed_at, s.created_at,
              u.full_name AS completed_by_name
       FROM subtasks s
       LEFT JOIN users u ON u.id = s.completed_by
       ORDER BY s.task_id ASC, s.position ASC, s.id ASC`
    );

    const subtasksByTask = new Map();
    for (const s of subtaskRows) {
      const list = subtasksByTask.get(s.task_id) || [];
      list.push({ ...s, is_completed: Boolean(s.is_completed) });
      subtasksByTask.set(s.task_id, list);
    }

    const allEnriched = taskRows.map((t) => {
      const subs = subtasksByTask.get(t.id) || [];
      const total = subs.length;
      const completed = subs.filter((s) => s.is_completed).length;
      return {
        ...t,
        subtasks: subs,
        total_subtasks: total,
        completed_subtasks: completed,
        progress_pct: calculateTaskProgress(total, completed, t.status),
      };
    });

    const stats = calculateDashboardStats(allEnriched, req.user.id);

    const filtered = allEnriched.filter((task) => {
      if (filter === 'assigned' && task.assigned_to !== req.user.id) return false;
      if (filter === 'mine' && task.created_by !== req.user.id && task.assigned_to !== req.user.id) return false;
      if (filter === 'delegated' && !(task.created_by === req.user.id && task.assigned_to !== req.user.id)) return false;
      if (filter === 'completed' && task.status !== 'completed') return false;

      if (priority && VALID_PRIORITIES.has(priority) && task.priority !== priority) return false;

      if (search) {
        const haystack = [
          task.title,
          task.description || '',
          task.assignee_name,
          task.creator_name,
          ...task.subtasks.map((s) => s.title),
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(search)) return false;
      }

      return true;
    });

    return res.json({ tasks: filtered, stats });
  } catch (err) {
    return next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const title = String(req.body.title || '').trim();
    const description = String(req.body.description || '').trim() || null;
    const priority = VALID_PRIORITIES.has(req.body.priority) ? req.body.priority : 'medium';
    const dueDate = req.body.due_date ? String(req.body.due_date).slice(0, 10) : null;
    const assignedTo = req.body.assigned_to ? Number(req.body.assigned_to) : req.user.id;
    const rawSubtasks = Array.isArray(req.body.subtasks) ? req.body.subtasks : [];

    if (!title || title.length > 200) {
      return res.status(400).json({ error: 'El título de la tarea es obligatorio (máximo 200 caracteres).' });
    }

    const targetUsers = await query('SELECT id, username FROM users WHERE id = ?', [assignedTo]);
    if (targetUsers.length === 0) {
      return res.status(404).json({ error: 'El usuario asignado no existe.' });
    }

    const taskId = await withTransaction(async (conn) => {
      const [result] = await conn.execute(
        `INSERT INTO tasks (title, description, status, priority, due_date, created_by, assigned_to)
         VALUES (?, ?, 'pending', ?, ?, ?, ?)`,
        [title, description, priority, dueDate, req.user.id, assignedTo]
      );

      const newTaskId = result.insertId;

      const cleanSubtasks = rawSubtasks
        .map((s) => (typeof s === 'string' ? s.trim() : String(s?.title || '').trim()))
        .filter((s) => s.length > 0)
        .slice(0, 50);

      for (let i = 0; i < cleanSubtasks.length; i += 1) {
        await conn.execute(
          'INSERT INTO subtasks (task_id, title, is_completed, position) VALUES (?, ?, 0, ?)',
          [newTaskId, cleanSubtasks[i].slice(0, 200), i + 1]
        );
      }

      if (assignedTo !== req.user.id) {
        await conn.execute(
          `INSERT INTO task_delegations (task_id, from_user_id, to_user_id, note)
           VALUES (?, ?, ?, ?)`,
          [newTaskId, req.user.id, assignedTo, 'Asignación inicial al crear la tarea']
        );
      }

      return newTaskId;
    });

    await logActivity({
      userId: req.user.id,
      action: 'TASK_CREATE',
      entityType: 'task',
      entityId: taskId,
      details: {
        title,
        assigned_to: targetUsers[0].username,
        subtasks_count: rawSubtasks.length,
      },
      ipAddress: getClientIp(req),
    });

    const task = await getEnrichedTaskById(taskId);
    return res.status(201).json({ task });
  } catch (err) {
    return next(err);
  }
});

router.patch('/:id', async (req, res, next) => {
  try {
    const taskId = Number(req.params.id);
    const existing = await query('SELECT * FROM tasks WHERE id = ?', [taskId]);
    if (existing.length === 0) {
      return res.status(404).json({ error: 'Tarea no encontrada.' });
    }

    const current = existing[0];
    const title = req.body.title !== undefined ? String(req.body.title).trim() : current.title;
    const description =
      req.body.description !== undefined ? String(req.body.description).trim() || null : current.description;
    const priority =
      req.body.priority !== undefined && VALID_PRIORITIES.has(req.body.priority)
        ? req.body.priority
        : current.priority;
    const status =
      req.body.status !== undefined && VALID_STATUSES.has(req.body.status)
        ? req.body.status
        : current.status;
    const dueDate =
      req.body.due_date !== undefined
        ? req.body.due_date
          ? String(req.body.due_date).slice(0, 10)
          : null
        : current.due_date;

    if (!title || title.length > 200) {
      return res.status(400).json({ error: 'El título es obligatorio (máximo 200 caracteres).' });
    }

    await query(
      `UPDATE tasks
       SET title = ?, description = ?, priority = ?, status = ?, due_date = ?,
           completed_at = CASE WHEN ? = 'completed' THEN COALESCE(completed_at, NOW()) ELSE NULL END
       WHERE id = ?`,
      [title, description, priority, status, dueDate, status, taskId]
    );

    await logActivity({
      userId: req.user.id,
      action: 'TASK_UPDATE',
      entityType: 'task',
      entityId: taskId,
      details: { title, status, priority },
      ipAddress: getClientIp(req),
    });

    const task = await getEnrichedTaskById(taskId);
    return res.json({ task });
  } catch (err) {
    return next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const taskId = Number(req.params.id);
    const existing = await query('SELECT id, title, created_by, assigned_to FROM tasks WHERE id = ?', [taskId]);
    if (existing.length === 0) {
      return res.status(404).json({ error: 'Tarea no encontrada.' });
    }

    const task = existing[0];
    if (task.created_by !== req.user.id && task.assigned_to !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Solo el creador, el responsable o un administrador puede eliminar esta tarea.' });
    }

    await query('DELETE FROM tasks WHERE id = ?', [taskId]);

    await logActivity({
      userId: req.user.id,
      action: 'TASK_DELETE',
      entityType: 'task',
      entityId: taskId,
      details: { title: task.title },
      ipAddress: getClientIp(req),
    });

    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/delegate', async (req, res, next) => {
  try {
    const taskId = Number(req.params.id);
    const toUserId = Number(req.body.to_user_id);
    const note = String(req.body.note || '').trim().slice(0, 300) || null;

    if (!toUserId) {
      return res.status(400).json({ error: 'Debes seleccionar un usuario destino para delegar la tarea.' });
    }

    const existing = await query('SELECT id, title, assigned_to FROM tasks WHERE id = ?', [taskId]);
    if (existing.length === 0) {
      return res.status(404).json({ error: 'Tarea no encontrada.' });
    }

    const targetUsers = await query('SELECT id, username, full_name FROM users WHERE id = ?', [toUserId]);
    if (targetUsers.length === 0) {
      return res.status(404).json({ error: 'El usuario destino no existe.' });
    }

    if (Number(existing[0].assigned_to) === toUserId) {
      return res.status(400).json({ error: 'La tarea ya está asignada a ese usuario.' });
    }

    await withTransaction(async (conn) => {
      await conn.execute('UPDATE tasks SET assigned_to = ? WHERE id = ?', [toUserId, taskId]);
      await conn.execute(
        `INSERT INTO task_delegations (task_id, from_user_id, to_user_id, note)
         VALUES (?, ?, ?, ?)`,
        [taskId, req.user.id, toUserId, note]
      );
    });

    await logActivity({
      userId: req.user.id,
      action: 'TASK_DELEGATE',
      entityType: 'task',
      entityId: taskId,
      details: {
        title: existing[0].title,
        to_user_id: toUserId,
        to_username: targetUsers[0].username,
        note,
      },
      ipAddress: getClientIp(req),
    });

    const task = await getEnrichedTaskById(taskId);
    return res.json({ task });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id/delegations', async (req, res, next) => {
  try {
    const taskId = Number(req.params.id);
    const delegations = await query(
      `SELECT d.id, d.task_id, d.note, d.created_at,
              uf.full_name AS from_name, uf.username AS from_username,
              ut.full_name AS to_name, ut.username AS to_username
       FROM task_delegations d
       INNER JOIN users uf ON uf.id = d.from_user_id
       INNER JOIN users ut ON ut.id = d.to_user_id
       WHERE d.task_id = ?
       ORDER BY d.created_at DESC`,
      [taskId]
    );
    return res.json({ delegations });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/subtasks', async (req, res, next) => {
  try {
    const taskId = Number(req.params.id);
    const title = String(req.body.title || '').trim();

    if (!title || title.length > 200) {
      return res.status(400).json({ error: 'El título de la subtarea es obligatorio (máximo 200 caracteres).' });
    }

    const existing = await query('SELECT id FROM tasks WHERE id = ?', [taskId]);
    if (existing.length === 0) {
      return res.status(404).json({ error: 'Tarea no encontrada.' });
    }

    const subtaskId = await withTransaction(async (conn) => {
      const [maxRows] = await conn.execute(
        'SELECT COALESCE(MAX(position), 0) AS max_pos FROM subtasks WHERE task_id = ?',
        [taskId]
      );
      const nextPos = Number(maxRows[0].max_pos) + 1;

      const [result] = await conn.execute(
        'INSERT INTO subtasks (task_id, title, is_completed, position) VALUES (?, ?, 0, ?)',
        [taskId, title, nextPos]
      );

      await syncParentTaskFromSubtasks(conn, taskId);
      return result.insertId;
    });

    await logActivity({
      userId: req.user.id,
      action: 'SUBTASK_CREATE',
      entityType: 'subtask',
      entityId: subtaskId,
      details: { task_id: taskId, title },
      ipAddress: getClientIp(req),
    });

    const task = await getEnrichedTaskById(taskId);
    return res.status(201).json({ task });
  } catch (err) {
    return next(err);
  }
});

router.patch('/:id/subtasks/:subtaskId', async (req, res, next) => {
  try {
    const taskId = Number(req.params.id);
    const subtaskId = Number(req.params.subtaskId);

    const existing = await query(
      'SELECT id, title, is_completed FROM subtasks WHERE id = ? AND task_id = ?',
      [subtaskId, taskId]
    );
    if (existing.length === 0) {
      return res.status(404).json({ error: 'Subtarea no encontrada.' });
    }

    const current = existing[0];
    const nextCompleted =
      req.body.is_completed !== undefined ? Boolean(req.body.is_completed) : Boolean(current.is_completed);
    const nextTitle = req.body.title !== undefined ? String(req.body.title).trim() : current.title;

    if (!nextTitle || nextTitle.length > 200) {
      return res.status(400).json({ error: 'El título de la subtarea no es válido.' });
    }

    await withTransaction(async (conn) => {
      await conn.execute(
        `UPDATE subtasks
         SET title = ?,
             is_completed = ?,
             completed_by = ?,
             completed_at = CASE WHEN ? = 1 THEN NOW() ELSE NULL END
         WHERE id = ? AND task_id = ?`,
        [nextTitle, nextCompleted ? 1 : 0, nextCompleted ? req.user.id : null, nextCompleted ? 1 : 0, subtaskId, taskId]
      );

      await syncParentTaskFromSubtasks(conn, taskId);
    });

    await logActivity({
      userId: req.user.id,
      action: 'SUBTASK_TOGGLE',
      entityType: 'subtask',
      entityId: subtaskId,
      details: { task_id: taskId, title: nextTitle, is_completed: nextCompleted },
      ipAddress: getClientIp(req),
    });

    const task = await getEnrichedTaskById(taskId);
    return res.json({ task });
  } catch (err) {
    return next(err);
  }
});

router.delete('/:id/subtasks/:subtaskId', async (req, res, next) => {
  try {
    const taskId = Number(req.params.id);
    const subtaskId = Number(req.params.subtaskId);

    const existing = await query(
      'SELECT id, title FROM subtasks WHERE id = ? AND task_id = ?',
      [subtaskId, taskId]
    );
    if (existing.length === 0) {
      return res.status(404).json({ error: 'Subtarea no encontrada.' });
    }

    await withTransaction(async (conn) => {
      await conn.execute('DELETE FROM subtasks WHERE id = ? AND task_id = ?', [subtaskId, taskId]);
      await syncParentTaskFromSubtasks(conn, taskId);
    });

    await logActivity({
      userId: req.user.id,
      action: 'SUBTASK_DELETE',
      entityType: 'subtask',
      entityId: subtaskId,
      details: { task_id: taskId, title: existing[0].title },
      ipAddress: getClientIp(req),
    });

    const task = await getEnrichedTaskById(taskId);
    return res.json({ task });
  } catch (err) {
    return next(err);
  }
});

export default router;
