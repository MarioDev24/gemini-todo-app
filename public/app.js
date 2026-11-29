const state = {
  user: null,
  users: [],
  tasks: [],
  stats: null,
  filter: 'all',
  priority: '',
  search: '',
  logScope: 'team',
};

const PRIORITY_LABELS = { high: 'Alta', medium: 'Media', low: 'Baja' };
const STATUS_LABELS = { pending: 'Pendiente', in_progress: 'En progreso', completed: 'Completada' };
const ACTION_LABELS = {
  REGISTER: 'Registro',
  LOGIN: 'Inicio de sesión',
  LOGIN_FAILED: 'Intento fallido',
  LOGOUT: 'Cierre de sesión',
  TASK_CREATE: 'Tarea creada',
  TASK_UPDATE: 'Tarea actualizada',
  TASK_DELETE: 'Tarea eliminada',
  TASK_DELEGATE: 'Tarea delegada',
  SUBTASK_CREATE: 'Subtarea agregada',
  SUBTASK_TOGGLE: 'Subtarea actualizada',
  SUBTASK_DELETE: 'Subtarea eliminada',
};

const els = {
  toast: document.getElementById('toast'),
  authView: document.getElementById('authView'),
  appView: document.getElementById('appView'),
  tabLogin: document.getElementById('tabLogin'),
  tabRegister: document.getElementById('tabRegister'),
  loginForm: document.getElementById('loginForm'),
  registerForm: document.getElementById('registerForm'),
  loginServerError: document.getElementById('loginServerError'),
  registerServerError: document.getElementById('registerServerError'),
  currentUserBadge: document.getElementById('currentUserBadge'),
  logoutBtn: document.getElementById('logoutBtn'),
  openNewTaskBtn: document.getElementById('openNewTaskBtn'),
  openLogsBtn: document.getElementById('openLogsBtn'),
  statOverallPct: document.getElementById('statOverallPct'),
  statSubtasksRatio: document.getElementById('statSubtasksRatio'),
  statOverallBar: document.getElementById('statOverallBar'),
  statCompletedTasks: document.getElementById('statCompletedTasks'),
  statTotalTasks: document.getElementById('statTotalTasks'),
  statAssignedToMe: document.getElementById('statAssignedToMe'),
  statDelegatedByMe: document.getElementById('statDelegatedByMe'),
  priorityFilter: document.getElementById('priorityFilter'),
  searchInput: document.getElementById('searchInput'),
  tasksList: document.getElementById('tasksList'),
  taskDialog: document.getElementById('taskDialog'),
  taskDialogTitle: document.getElementById('taskDialogTitle'),
  taskForm: document.getElementById('taskForm'),
  taskIdInput: document.getElementById('taskIdInput'),
  taskTitleInput: document.getElementById('taskTitleInput'),
  taskDescInput: document.getElementById('taskDescInput'),
  taskPriorityInput: document.getElementById('taskPriorityInput'),
  taskDueDateInput: document.getElementById('taskDueDateInput'),
  taskAssigneeField: document.getElementById('taskAssigneeField'),
  taskAssigneeInput: document.getElementById('taskAssigneeInput'),
  initialSubtasksField: document.getElementById('initialSubtasksField'),
  initialSubtasksInput: document.getElementById('initialSubtasksInput'),
  delegateDialog: document.getElementById('delegateDialog'),
  delegateForm: document.getElementById('delegateForm'),
  delegateTaskId: document.getElementById('delegateTaskId'),
  delegateTaskContext: document.getElementById('delegateTaskContext'),
  delegateUserSelect: document.getElementById('delegateUserSelect'),
  delegateNoteInput: document.getElementById('delegateNoteInput'),
  delegationHistoryList: document.getElementById('delegationHistoryList'),
  logsDialog: document.getElementById('logsDialog'),
  logsContainer: document.getElementById('logsContainer'),
  refreshLogsBtn: document.getElementById('refreshLogsBtn'),
};

let toastTimer;
function showToast(message) {
  clearTimeout(toastTimer);
  els.toast.textContent = message;
  els.toast.hidden = false;
  toastTimer = setTimeout(() => {
    els.toast.hidden = true;
  }, 3200);
}

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function initials(name = '') {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('') || '?';
}

function formatDateTime(iso) {
  if (!iso) return '';
  return new Intl.DateTimeFormat('es', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(iso));
}

async function api(url, options = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Error HTTP ${res.status}`);
  }
  return data;
}

/* Fallback obligatorio para <dialog closedby="any"> en navegadores sin soporte */
function initDialogLightDismissFallback() {
  if ('closedBy' in HTMLDialogElement.prototype) return;

  document.querySelectorAll('dialog[closedby="any"]').forEach((dialog) => {
    dialog.addEventListener('click', (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const isDialogContent =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (isDialogContent) return;
      dialog.close();
    });
  });
}

/* Sincronización accesible de :user-invalid con aria-invalid y fallback */
function initAccessibleFormValidation() {
  const supportsUserInvalid = CSS.supports('selector(:user-invalid)');
  const dirtyState = new WeakMap();
  const announcer = document.createElement('div');
  announcer.setAttribute('aria-live', 'polite');
  announcer.className = 'visually-hidden';
  document.body.append(announcer);

  const linkError = (el, shown) => {
    const errorId = el.dataset?.error;
    if (!errorId) return;
    const ids = (el.getAttribute('aria-describedby') || '')
      .split(/\s+/)
      .filter((id) => id && id !== errorId);
    if (shown) ids.push(errorId);
    if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
    else el.removeAttribute('aria-describedby');
  };

  const syncField = (el, announce = false) => {
    if (!el.matches?.('input, select, textarea')) return;
    let isInvalid = false;

    if (supportsUserInvalid) {
      isInvalid = el.matches(':user-invalid');
    } else {
      const st = dirtyState.get(el);
      if (st?.hasInteracted && st?.hasBlurred) {
        isInvalid = !el.validity.valid;
        el.classList.toggle('user-invalid-fallback', isInvalid);
        el.classList.toggle('user-valid-fallback', !isInvalid);
      }
    }

    el.setAttribute('aria-invalid', isInvalid ? 'true' : 'false');
    linkError(el, isInvalid);

    if (announce && isInvalid && el.dataset?.error) {
      const errNode = document.getElementById(el.dataset.error);
      if (errNode) {
        announcer.textContent = '';
        setTimeout(() => {
          announcer.textContent = errNode.textContent.trim();
        }, 300);
      }
    }
  };

  document.addEventListener(
    'input',
    (e) => {
      const el = e.target;
      if (!el.matches?.('input, select, textarea')) return;
      const st = dirtyState.get(el) || { hasInteracted: false, hasBlurred: false };
      st.hasInteracted = true;
      dirtyState.set(el, st);
      syncField(el, false);
    },
    true
  );

  document.addEventListener(
    'blur',
    (e) => {
      const el = e.target;
      if (!el.matches?.('input, select, textarea')) return;
      const st = dirtyState.get(el) || { hasInteracted: false, hasBlurred: false };
      st.hasBlurred = true;
      dirtyState.set(el, st);
      syncField(el, true);
    },
    true
  );

  document.addEventListener(
    'invalid',
    (e) => {
      const el = e.target;
      dirtyState.set(el, { hasInteracted: true, hasBlurred: true });
      syncField(el, false);
    },
    true
  );
}

/* Renderizado */
function renderUserBadge() {
  if (!state.user) return;
  els.currentUserBadge.innerHTML = `
    <span class="avatar" style="background:${escapeHtml(state.user.avatar_color)}">${escapeHtml(initials(state.user.full_name))}</span>
    <span>${escapeHtml(state.user.full_name)}</span>
  `;
}

function renderStats() {
  const s = state.stats || {
    overall_progress_pct: 0,
    completed_subtasks: 0,
    total_subtasks: 0,
    completed_tasks: 0,
    total_tasks: 0,
    assigned_to_me: 0,
    delegated_by_me: 0,
  };

  els.statOverallPct.textContent = `${s.overall_progress_pct}%`;
  els.statSubtasksRatio.textContent = `${s.completed_subtasks} / ${s.total_subtasks} subtareas`;
  els.statOverallBar.style.width = `${s.overall_progress_pct}%`;
  els.statOverallBar.classList.toggle('done', s.overall_progress_pct === 100 && s.total_tasks > 0);

  els.statCompletedTasks.textContent = s.completed_tasks;
  els.statTotalTasks.textContent = `de ${s.total_tasks} totales`;
  els.statAssignedToMe.textContent = s.assigned_to_me;
  els.statDelegatedByMe.textContent = s.delegated_by_me;
}

function renderTasks() {
  if (state.tasks.length === 0) {
    els.tasksList.innerHTML = `
      <div class="empty-state">
        <p><strong>No hay tareas para mostrar con este filtro.</strong></p>
        <p>Crea una nueva tarea o ajusta los filtros de búsqueda.</p>
      </div>
    `;
    return;
  }

  els.tasksList.innerHTML = state.tasks
    .map((task) => {
      const isCompleted = task.status === 'completed';
      const isDelegated = task.created_by !== task.assigned_to;
      const canDelete =
        task.created_by === state.user.id ||
        task.assigned_to === state.user.id ||
        state.user.role === 'admin';

      const subtasksHtml = task.subtasks
        .map(
          (sub) => `
          <li class="subtask-item ${sub.is_completed ? 'done' : ''}">
            <label class="subtask-label">
              <input
                type="checkbox"
                data-action="toggle-subtask"
                data-task-id="${task.id}"
                data-subtask-id="${sub.id}"
                ${sub.is_completed ? 'checked' : ''}
              >
              <span class="subtask-text">${escapeHtml(sub.title)}</span>
            </label>
            ${sub.completed_by_name ? `<span class="subtask-by">✓ ${escapeHtml(sub.completed_by_name)}</span>` : ''}
            <button
              type="button"
              class="btn btn-danger-ghost"
              data-action="delete-subtask"
              data-task-id="${task.id}"
              data-subtask-id="${sub.id}"
              aria-label="Eliminar subtarea"
            >✕</button>
          </li>
        `
        )
        .join('');

      return `
        <article class="task-card ${isCompleted ? 'is-completed' : ''}" data-task-id="${task.id}">
          <div class="task-top">
            <div class="task-title-wrap">
              <h3 class="task-title">${escapeHtml(task.title)}</h3>
              <span class="badge badge-${escapeHtml(task.priority)}">${PRIORITY_LABELS[task.priority] || task.priority}</span>
              <span class="badge badge-${escapeHtml(task.status)}">${STATUS_LABELS[task.status] || task.status}</span>
            </div>
            <div class="task-actions">
              ${
                task.total_subtasks === 0
                  ? `<button type="button" class="btn btn-secondary btn-sm" data-action="toggle-task-status" data-task-id="${task.id}">
                      ${isCompleted ? 'Reabrir' : 'Marcar completada'}
                    </button>`
                  : ''
              }
              <button type="button" class="btn btn-secondary btn-sm" data-action="delegate-task" data-task-id="${task.id}">
                Delegar${task.delegation_count > 0 ? ` (${task.delegation_count})` : ''}
              </button>
              <button type="button" class="btn btn-secondary btn-sm" data-action="edit-task" data-task-id="${task.id}">
                Editar
              </button>
              ${
                canDelete
                  ? `<button type="button" class="btn btn-danger-ghost" data-action="delete-task" data-task-id="${task.id}">Eliminar</button>`
                  : ''
              }
            </div>
          </div>

          ${task.description ? `<p class="task-desc">${escapeHtml(task.description)}</p>` : ''}

          <div class="task-meta">
            <span class="meta-user">
              <span class="avatar" style="background:${escapeHtml(task.assignee_color)}">${escapeHtml(initials(task.assignee_name))}</span>
              Responsable: <strong>${escapeHtml(task.assignee_name)}</strong>
            </span>
            ${
              isDelegated
                ? `<span>Delegada por: <strong>${escapeHtml(task.creator_name)}</strong></span>`
                : `<span>Creada por: ${escapeHtml(task.creator_name)}</span>`
            }
            ${task.due_date ? `<span>Vence: <strong>${escapeHtml(task.due_date)}</strong></span>` : ''}
          </div>

          <div class="task-progress-row">
            <span>Progreso: <strong>${task.progress_pct}%</strong></span>
            <span>${
              task.total_subtasks > 0
                ? `${task.completed_subtasks} de ${task.total_subtasks} subtareas completadas`
                : isCompleted
                  ? 'Tarea completada'
                  : 'Sin subtareas registradas'
            }</span>
          </div>
          <div class="progress-track" role="progressbar" aria-valuenow="${task.progress_pct}" aria-valuemin="0" aria-valuemax="100">
            <div class="progress-fill ${task.progress_pct === 100 ? 'done' : ''}" style="width: ${task.progress_pct}%"></div>
          </div>

          <div class="subtasks-box">
            ${task.subtasks.length > 0 ? `<ul class="subtask-list">${subtasksHtml}</ul>` : ''}
            <form class="add-subtask-form" data-action="add-subtask" data-task-id="${task.id}">
              <input type="text" name="subtask_title" placeholder="Añadir nueva subtarea..." maxlength="200" required aria-label="Título de nueva subtarea">
              <button type="submit" class="btn btn-secondary btn-sm">Añadir</button>
            </form>
          </div>
        </article>
      `;
    })
    .join('');
}

/* Carga de datos */
async function loadUsers() {
  const { users } = await api('/api/auth/users');
  state.users = users;
}

async function loadTasks() {
  const params = new URLSearchParams({ filter: state.filter });
  if (state.priority) params.set('priority', state.priority);
  if (state.search) params.set('search', state.search);

  const data = await api(`/api/tasks?${params.toString()}`);
  state.tasks = data.tasks;
  state.stats = data.stats;
  renderStats();
  renderTasks();
}

async function loadLogs() {
  els.logsContainer.innerHTML = '<p class="subtitle">Cargando registros...</p>';
  try {
    const { logs } = await api(`/api/logs?scope=${encodeURIComponent(state.logScope)}&limit=50`);
    if (logs.length === 0) {
      els.logsContainer.innerHTML = '<p class="subtitle">No hay eventos registrados todavía.</p>';
      return;
    }

    els.logsContainer.innerHTML = logs
      .map((log) => {
        const who = log.full_name || 'Sistema / Anónimo';
        const detailsText = log.details
          ? Object.entries(log.details)
              .filter(([, v]) => v !== null && v !== '')
              .map(([k, v]) => `${k}: ${v}`)
              .join(' · ')
          : '';
        return `
          <div class="log-item">
            <div>
              <span class="log-action">${escapeHtml(ACTION_LABELS[log.action] || log.action)}</span>
              <strong>${escapeHtml(who)}</strong>
              ${detailsText ? `<div class="subtitle">${escapeHtml(detailsText)}</div>` : ''}
            </div>
            <span class="log-time">${escapeHtml(formatDateTime(log.created_at))}</span>
          </div>
        `;
      })
      .join('');
  } catch (err) {
    els.logsContainer.innerHTML = `<p class="server-error">${escapeHtml(err.message)}</p>`;
  }
}

function showAuth() {
  state.user = null;
  els.appView.hidden = true;
  els.authView.hidden = false;
}

async function showApp(user) {
  state.user = user;
  els.authView.hidden = true;
  els.appView.hidden = false;
  renderUserBadge();
  await Promise.all([loadUsers(), loadTasks()]);
}

function populateUserSelect(selectEl, selectedId) {
  selectEl.innerHTML = state.users
    .map(
      (u) =>
        `<option value="${u.id}" ${Number(u.id) === Number(selectedId) ? 'selected' : ''}>
          ${escapeHtml(u.full_name)} (@${escapeHtml(u.username)})
        </option>`
    )
    .join('');
}

function openCreateTaskModal() {
  els.taskDialogTitle.textContent = 'Nueva tarea';
  els.taskForm.reset();
  els.taskIdInput.value = '';
  els.taskAssigneeField.hidden = false;
  els.initialSubtasksField.hidden = false;
  populateUserSelect(els.taskAssigneeInput, state.user.id);
  els.taskDialog.showModal();
}

function openEditTaskModal(taskId) {
  const task = state.tasks.find((t) => t.id === Number(taskId));
  if (!task) return;
  els.taskDialogTitle.textContent = 'Editar tarea';
  els.taskIdInput.value = task.id;
  els.taskTitleInput.value = task.title;
  els.taskDescInput.value = task.description || '';
  els.taskPriorityInput.value = task.priority;
  els.taskDueDateInput.value = task.due_date || '';
  els.taskAssigneeField.hidden = true;
  els.initialSubtasksField.hidden = true;
  els.taskDialog.showModal();
}

async function openDelegateModal(taskId) {
  const task = state.tasks.find((t) => t.id === Number(taskId));
  if (!task) return;

  els.delegateForm.reset();
  els.delegateTaskId.value = task.id;
  els.delegateTaskContext.innerHTML = `
    <strong>${escapeHtml(task.title)}</strong><br>
    Responsable actual: ${escapeHtml(task.assignee_name)} (@${escapeHtml(task.assignee_username)})
  `;

  const otherUsers = state.users.filter((u) => u.id !== task.assigned_to);
  if (otherUsers.length === 0) {
    els.delegateUserSelect.innerHTML = '<option value="">No hay otros usuarios registrados</option>';
  } else {
    els.delegateUserSelect.innerHTML = otherUsers
      .map((u) => `<option value="${u.id}">${escapeHtml(u.full_name)} (@${escapeHtml(u.username)})</option>`)
      .join('');
  }

  els.delegationHistoryList.innerHTML = '<li>Cargando historial...</li>';
  els.delegateDialog.showModal();

  try {
    const { delegations } = await api(`/api/tasks/${task.id}/delegations`);
    if (delegations.length === 0) {
      els.delegationHistoryList.innerHTML = '<li>Esta tarea aún no ha sido delegada.</li>';
    } else {
      els.delegationHistoryList.innerHTML = delegations
        .map(
          (d) => `
          <li>
            <strong>${escapeHtml(d.from_name)}</strong> → <strong>${escapeHtml(d.to_name)}</strong>
            <span class="log-time">(${escapeHtml(formatDateTime(d.created_at))})</span>
            ${d.note ? `<div class="subtitle">${escapeHtml(d.note)}</div>` : ''}
          </li>
        `
        )
        .join('');
    }
  } catch (err) {
    els.delegationHistoryList.innerHTML = `<li>${escapeHtml(err.message)}</li>`;
  }
}

/* Eventos */
function bindEvents() {
  els.tabLogin.addEventListener('click', () => {
    els.tabLogin.classList.add('active');
    els.tabLogin.setAttribute('aria-selected', 'true');
    els.tabRegister.classList.remove('active');
    els.tabRegister.setAttribute('aria-selected', 'false');
    els.loginForm.hidden = false;
    els.registerForm.hidden = true;
    els.loginServerError.hidden = true;
  });

  els.tabRegister.addEventListener('click', () => {
    els.tabRegister.classList.add('active');
    els.tabRegister.setAttribute('aria-selected', 'true');
    els.tabLogin.classList.remove('active');
    els.tabLogin.setAttribute('aria-selected', 'false');
    els.registerForm.hidden = false;
    els.loginForm.hidden = true;
    els.registerServerError.hidden = true;
  });

  document.querySelectorAll('.toggle-password').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = document.getElementById(btn.dataset.target);
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      btn.textContent = showing ? 'Mostrar' : 'Ocultar';
    });
  });

  document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById(btn.dataset.closeDialog)?.close();
    });
  });

  els.loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.loginServerError.hidden = true;
    const formData = new FormData(els.loginForm);
    try {
      const { user } = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          identifier: formData.get('identifier'),
          password: formData.get('password'),
        }),
      });
      await showApp(user);
      showToast(`Bienvenido, ${user.full_name}`);
    } catch (err) {
      els.loginServerError.textContent = err.message;
      els.loginServerError.hidden = false;
    }
  });

  els.registerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    els.registerServerError.hidden = true;
    const formData = new FormData(els.registerForm);
    try {
      const { user } = await api('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          full_name: formData.get('full_name'),
          email: formData.get('email'),
          password: formData.get('password'),
        }),
      });
      await showApp(user);
      showToast('Cuenta creada e iniciada correctamente');
    } catch (err) {
      els.registerServerError.textContent = err.message;
      els.registerServerError.hidden = false;
    }
  });

  els.logoutBtn.addEventListener('click', async () => {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    showAuth();
    showToast('Sesión cerrada');
  });

  els.openNewTaskBtn.addEventListener('click', openCreateTaskModal);

  els.openLogsBtn.addEventListener('click', () => {
    els.logsDialog.showModal();
    loadLogs();
  });

  els.refreshLogsBtn.addEventListener('click', loadLogs);

  document.querySelectorAll('[data-log-scope]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-log-scope]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.logScope = btn.dataset.logScope;
      loadLogs();
    });
  });

  document.querySelectorAll('[data-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-filter]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.filter = btn.dataset.filter;
      loadTasks();
    });
  });

  els.priorityFilter.addEventListener('change', () => {
    state.priority = els.priorityFilter.value;
    loadTasks();
  });

  let searchTimer;
  els.searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.search = els.searchInput.value.trim();
      loadTasks();
    }, 220);
  });

  els.taskForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const taskId = els.taskIdInput.value;
    const payload = {
      title: els.taskTitleInput.value.trim(),
      description: els.taskDescInput.value.trim(),
      priority: els.taskPriorityInput.value,
      due_date: els.taskDueDateInput.value || null,
    };

    try {
      if (taskId) {
        await api(`/api/tasks/${taskId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        showToast('Tarea actualizada');
      } else {
        payload.assigned_to = Number(els.taskAssigneeInput.value);
        payload.subtasks = els.initialSubtasksInput.value
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean);
        await api('/api/tasks', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast('Tarea creada');
      }
      els.taskDialog.close();
      await loadTasks();
    } catch (err) {
      showToast(err.message);
    }
  });

  els.delegateForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const taskId = els.delegateTaskId.value;
    const toUserId = Number(els.delegateUserSelect.value);
    if (!toUserId) {
      showToast('Selecciona un usuario válido');
      return;
    }

    try {
      await api(`/api/tasks/${taskId}/delegate`, {
        method: 'POST',
        body: JSON.stringify({
          to_user_id: toUserId,
          note: els.delegateNoteInput.value.trim(),
        }),
      });
      els.delegateDialog.close();
      showToast('Tarea delegada correctamente');
      await loadTasks();
    } catch (err) {
      showToast(err.message);
    }
  });

  els.tasksList.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn || btn.tagName === 'INPUT' || btn.tagName === 'FORM') return;

    const { action, taskId, subtaskId } = btn.dataset;
    try {
      if (action === 'edit-task') {
        openEditTaskModal(taskId);
      } else if (action === 'delegate-task') {
        await openDelegateModal(taskId);
      } else if (action === 'delete-task') {
        if (!window.confirm('¿Seguro que deseas eliminar esta tarea y sus subtareas?')) return;
        await api(`/api/tasks/${taskId}`, { method: 'DELETE' });
        showToast('Tarea eliminada');
        await loadTasks();
      } else if (action === 'toggle-task-status') {
        const task = state.tasks.find((t) => t.id === Number(taskId));
        const nextStatus = task?.status === 'completed' ? 'pending' : 'completed';
        await api(`/api/tasks/${taskId}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: nextStatus }),
        });
        await loadTasks();
      } else if (action === 'delete-subtask') {
        await api(`/api/tasks/${taskId}/subtasks/${subtaskId}`, { method: 'DELETE' });
        await loadTasks();
      }
    } catch (err) {
      showToast(err.message);
    }
  });

  els.tasksList.addEventListener('change', async (e) => {
    const checkbox = e.target.closest('input[data-action="toggle-subtask"]');
    if (!checkbox) return;
    const { taskId, subtaskId } = checkbox.dataset;
    try {
      await api(`/api/tasks/${taskId}/subtasks/${subtaskId}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_completed: checkbox.checked }),
      });
      await loadTasks();
    } catch (err) {
      checkbox.checked = !checkbox.checked;
      showToast(err.message);
    }
  });

  els.tasksList.addEventListener('submit', async (e) => {
    const form = e.target.closest('form[data-action="add-subtask"]');
    if (!form) return;
    e.preventDefault();
    const taskId = form.dataset.taskId;
    const input = form.elements.subtask_title;
    const title = input.value.trim();
    if (!title) return;

    try {
      await api(`/api/tasks/${taskId}/subtasks`, {
        method: 'POST',
        body: JSON.stringify({ title }),
      });
      input.value = '';
      await loadTasks();
    } catch (err) {
      showToast(err.message);
    }
  });
}

async function bootstrap() {
  initDialogLightDismissFallback();
  initAccessibleFormValidation();
  bindEvents();

  try {
    const { user } = await api('/api/auth/me');
    await showApp(user);
  } catch {
    showAuth();
  }
}

bootstrap();
