import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDashboardStats,
  calculateTaskProgress,
  deriveTaskStatusFromSubtasks,
} from '../src/utils/progress.js';
import { createApp } from '../src/app.js';

test('calculateTaskProgress calcula porcentaje con subtareas y sin subtareas', () => {
  assert.equal(calculateTaskProgress(4, 2, 'in_progress'), 50);
  assert.equal(calculateTaskProgress(3, 2, 'in_progress'), 67);
  assert.equal(calculateTaskProgress(4, 4, 'completed'), 100);
  assert.equal(calculateTaskProgress(4, 0, 'pending'), 0);
  assert.equal(calculateTaskProgress(0, 0, 'pending'), 0);
  assert.equal(calculateTaskProgress(0, 0, 'completed'), 100);
});

test('deriveTaskStatusFromSubtasks actualiza estado según subtareas completadas', () => {
  assert.equal(deriveTaskStatusFromSubtasks(3, 3, 'in_progress'), 'completed');
  assert.equal(deriveTaskStatusFromSubtasks(3, 1, 'pending'), 'in_progress');
  assert.equal(deriveTaskStatusFromSubtasks(3, 0, 'completed'), 'pending');
  assert.equal(deriveTaskStatusFromSubtasks(0, 0, 'in_progress'), 'in_progress');
});

test('calculateDashboardStats resume avance global, completadas y delegaciones', () => {
  const tasks = [
    { status: 'completed', total_subtasks: 2, completed_subtasks: 2, progress_pct: 100, created_by: 1, assigned_to: 1 },
    { status: 'in_progress', total_subtasks: 4, completed_subtasks: 2, progress_pct: 50, created_by: 1, assigned_to: 2 },
    { status: 'pending', total_subtasks: 2, completed_subtasks: 0, progress_pct: 0, created_by: 3, assigned_to: 1 },
  ];

  const stats = calculateDashboardStats(tasks, 1);
  assert.equal(stats.total_tasks, 3);
  assert.equal(stats.completed_tasks, 1);
  assert.equal(stats.in_progress_tasks, 1);
  assert.equal(stats.pending_tasks, 1);
  assert.equal(stats.total_subtasks, 8);
  assert.equal(stats.completed_subtasks, 4);
  assert.equal(stats.overall_progress_pct, 50);
  assert.equal(stats.assigned_to_me, 2);
  assert.equal(stats.delegated_by_me, 1);
});

test('Express app responde 401 en rutas protegidas y sirve index.html en /', async () => {
  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const authRes = await fetch(`${baseUrl}/api/tasks`);
    assert.equal(authRes.status, 401);

    const notFoundApi = await fetch(`${baseUrl}/api/ruta-inexistente`);
    assert.equal(notFoundApi.status, 404);

    const htmlRes = await fetch(`${baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /TaskFlow/);
    assert.match(html, /closedby="any"/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
