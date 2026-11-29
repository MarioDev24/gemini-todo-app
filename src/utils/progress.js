const AVATAR_PALETTE = [
  '#2563eb',
  '#059669',
  '#7c3aed',
  '#d97706',
  '#dc2626',
  '#0891b2',
  '#4f46e5',
  '#be185d',
];

export function pickAvatarColor(seed = '') {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
}

/**
 * Calcula el porcentaje de realización de una tarea a partir de sus subtareas.
 * Si no tiene subtareas, usa el estado de la tarea (completed = 100%, resto = 0%).
 */
export function calculateTaskProgress(totalSubtasks, completedSubtasks, status) {
  const total = Number(totalSubtasks) || 0;
  const completed = Math.min(total, Math.max(0, Number(completedSubtasks) || 0));

  if (total > 0) {
    return Math.round((completed / total) * 100);
  }
  return status === 'completed' ? 100 : 0;
}

/**
 * Determina el nuevo estado de una tarea cuando cambian sus subtareas.
 */
export function deriveTaskStatusFromSubtasks(totalSubtasks, completedSubtasks, currentStatus) {
  const total = Number(totalSubtasks) || 0;
  const completed = Number(completedSubtasks) || 0;

  if (total === 0) {
    return currentStatus;
  }
  if (completed === total) {
    return 'completed';
  }
  if (completed > 0) {
    return 'in_progress';
  }
  return currentStatus === 'completed' ? 'pending' : currentStatus;
}

/**
 * Calcula las métricas globales para el dashboard.
 */
export function calculateDashboardStats(tasks, currentUserId) {
  const totalTasks = tasks.length;
  let completedTasks = 0;
  let inProgressTasks = 0;
  let pendingTasks = 0;
  let totalSubtasks = 0;
  let completedSubtasks = 0;
  let assignedToMe = 0;
  let delegatedByMe = 0;
  let progressSum = 0;

  for (const task of tasks) {
    if (task.status === 'completed') completedTasks += 1;
    else if (task.status === 'in_progress') inProgressTasks += 1;
    else pendingTasks += 1;

    totalSubtasks += Number(task.total_subtasks) || 0;
    completedSubtasks += Number(task.completed_subtasks) || 0;
    progressSum += Number(task.progress_pct) || 0;

    if (currentUserId && Number(task.assigned_to) === Number(currentUserId)) {
      assignedToMe += 1;
    }
    if (
      currentUserId &&
      Number(task.created_by) === Number(currentUserId) &&
      Number(task.assigned_to) !== Number(currentUserId)
    ) {
      delegatedByMe += 1;
    }
  }

  const overallProgressPct =
    totalSubtasks > 0
      ? Math.round((completedSubtasks / totalSubtasks) * 100)
      : totalTasks > 0
        ? Math.round(progressSum / totalTasks)
        : 0;

  return {
    total_tasks: totalTasks,
    completed_tasks: completedTasks,
    in_progress_tasks: inProgressTasks,
    pending_tasks: pendingTasks,
    total_subtasks: totalSubtasks,
    completed_subtasks: completedSubtasks,
    overall_progress_pct: overallProgressPct,
    assigned_to_me: assignedToMe,
    delegated_by_me: delegatedByMe,
  };
}
