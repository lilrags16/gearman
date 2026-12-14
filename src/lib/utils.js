export const STATUS_LABELS = {
  todo: 'To do',
  'in-progress': 'In progress',
  done: 'Done',
};

export const PRIORITY_LABELS = {
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

export const PROCUREMENT_LABELS = {
  needed: 'Need to buy',
  ordered: 'Ordered',
  received: 'On hand',
};

export function makeId(prefix = 'id') {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

// Readiness is derived from unfinished direct prerequisites. Manual
// completion takes precedence, even if a prerequisite is later reopened.
export function isTaskBlocked(task, tasks) {
  if (!task || task.status === 'done') return false;
  return (task.blockedBy || []).some((dependencyId) => {
    const dependency = tasks.find((candidate) => candidate.id === dependencyId);
    return dependency && dependency.status !== 'done';
  });
}

export function getBlockingTasks(task, tasks) {
  return (task.blockedBy || [])
    .map((id) => tasks.find((candidate) => candidate.id === id))
    .filter((candidate) => candidate && candidate.status !== 'done');
}

export function wouldCreateCycle(tasks, taskId, dependencyId) {
  if (taskId === dependencyId) return true;

  // Adding taskId → dependencyId closes a cycle if the dependency already
  // reaches taskId. Track visited tasks to handle old cyclic data safely.
  const visited = new Set();
  const stack = [dependencyId];
  while (stack.length) {
    const currentId = stack.pop();
    if (currentId === taskId) return true;
    if (visited.has(currentId)) continue;
    visited.add(currentId);
    const current = tasks.find((task) => task.id === currentId);
    stack.push(...(current?.blockedBy || []));
  }
  return false;
}

// Old workspaces only recorded a purchase flag. Prefer explicit status
// so an in-transit order stays distinct from parts already on the shelf.
export function partProcurementStatus(part) {
  if (['needed', 'ordered', 'received'].includes(part?.procurement)) {
    return part.procurement;
  }
  return part?.purchased ? 'received' : 'needed';
}

export function normalizePart(part = {}) {
  const procurement = partProcurementStatus(part);
  return {
    id: part.id || makeId('material'),
    name: part.name || '',
    partNumber: part.partNumber || '',
    supplier: part.supplier || '',
    sourceUrl: part.sourceUrl || '',
    details: part.details || '',
    quantity: part.quantity ?? 1,
    unit: part.unit || 'ea',
    cost: part.cost ?? '',
    procurement,
    purchased: procurement === 'received',
  };
}

export function normalizeSubtask(subtask = {}) {
  return {
    id: subtask.id || makeId('step'),
    title: subtask.title || '',
    done: Boolean(subtask.done),
    notes: subtask.notes || '',
    dueDate: subtask.dueDate || '',
  };
}

export function moveListItem(items, itemId, direction) {
  const index = items.findIndex((item) => item.id === itemId);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= items.length) return items;
  const moved = [...items];
  [moved[index], moved[target]] = [moved[target], moved[index]];
  return moved;
}

// Build the shopping list from the two storage locations. Keep the task
// ID alongside each part so edits can be routed back without a second copy.
export function projectParts(project) {
  const taskParts = (project?.tasks || []).flatMap((task) =>
    (task.materials || []).map((part) => ({
      part: normalizePart(part),
      taskId: task.id,
      taskTitle: task.title,
    })),
  );
  const unassigned = (project?.unassignedMaterials || []).map((part) => ({
    part: normalizePart(part),
    taskId: '',
    taskTitle: 'General project',
  }));
  return [...taskParts, ...unassigned];
}

export function projectMetrics(project) {
  const tasks = project?.tasks || [];
  const parts = projectParts(project).map((entry) => entry.part);
  const complete = tasks.filter((task) => task.status === 'done').length;
  const blocked = tasks.filter((task) => isTaskBlocked(task, tasks)).length;
  const ready = tasks.filter(
    (task) => task.status !== 'done' && !isTaskBlocked(task, tasks),
  ).length;
  // Counts represent line items. Only the dollar totals multiply by quantity.
  const partTotal = (part) => (Number(part.quantity) || 0) * (Number(part.cost) || 0);
  const materialTotal = parts.reduce((total, part) => total + partTotal(part), 0);
  const purchasedTotal = parts
    .filter((part) => partProcurementStatus(part) === 'received')
    .reduce((total, part) => total + partTotal(part), 0);
  const orderedTotal = parts
    .filter((part) => partProcurementStatus(part) === 'ordered')
    .reduce((total, part) => total + partTotal(part), 0);
  const neededTotal = parts
    .filter((part) => partProcurementStatus(part) === 'needed')
    .reduce((total, part) => total + partTotal(part), 0);

  return {
    total: tasks.length,
    complete,
    blocked,
    ready,
    percent: tasks.length ? Math.round((complete / tasks.length) * 100) : 0,
    materialTotal,
    purchasedTotal,
    orderedTotal,
    neededTotal,
    partCount: parts.length,
    neededCount: parts.filter((part) => partProcurementStatus(part) === 'needed').length,
    orderedCount: parts.filter((part) => partProcurementStatus(part) === 'ordered').length,
    receivedCount: parts.filter((part) => partProcurementStatus(part) === 'received').length,
  };
}

export function formatMoney(value) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);
}

export function formatDate(value, options = {}) {
  if (!value) return '';
  // Parse calendar dates at local noon to avoid shifting a due date across
  // midnight. Timestamps from activity records already include a time zone.
  const date = new Date(value.length === 10 ? `${value}T12:00:00` : value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    ...options,
  }).format(date);
}

export function relativeTime(value) {
  const date = new Date(value);
  const elapsed = Date.now() - date.getTime();
  if (Number.isNaN(elapsed)) return '';
  const minutes = Math.floor(elapsed / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return formatDate(value, { year: 'numeric' });
}

export function dueState(dateValue) {
  if (!dateValue) return null;
  const due = new Date(`${dateValue}T23:59:59`);
  const today = new Date();
  const diff = Math.ceil((due - today) / 86400000);
  if (diff < 0) return { label: `${Math.abs(diff)}d overdue`, tone: 'danger' };
  if (diff === 0) return { label: 'Due today', tone: 'warning' };
  if (diff <= 7) return { label: `Due in ${diff}d`, tone: 'warning' };
  return { label: formatDate(dateValue), tone: 'muted' };
}

export async function compressImage(file) {
  if (!file.type.startsWith('image/')) {
    throw new Error('Choose an image file.');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('Photos must be smaller than 15 MB.');
  }

  const source = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('That photo could not be read.'));
    reader.readAsDataURL(file);
  });

  const image = await new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('That photo could not be opened.'));
    img.src = source;
  });

  // The JPEG travels inline with every workspace save. Shrink large photos
  // before encoding, preserving aspect ratio and leaving small images unscaled.
  const maximum = 1600;
  const scale = Math.min(1, maximum / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.82);
}
