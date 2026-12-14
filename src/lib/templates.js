import { makeId, normalizePart, normalizeSubtask } from './utils';

export const BUILT_IN_TEMPLATES = [
  {
    id: 'template-fluid-service',
    name: 'Fluid service',
    description: 'Drain, inspect, refill, and document a routine fluid change.',
    priority: 'medium',
    subtasks: [
      { title: 'Warm the system and check for leaks' },
      { title: 'Drain fluid and inspect for debris' },
      { title: 'Replace filter, washer, or gasket' },
      { title: 'Refill to specification' },
      { title: 'Run, re-check level, and inspect for leaks' },
    ],
    materials: [
      { name: 'Correct-spec fluid', quantity: 1, unit: 'service', procurement: 'needed' },
      { name: 'Filter / sealing washer', quantity: 1, unit: 'ea', procurement: 'needed' },
    ],
    builtIn: true,
  },
  {
    id: 'template-brake-overhaul',
    name: 'Brake corner overhaul',
    description: 'A repeatable checklist for rebuilding and verifying one brake corner.',
    priority: 'high',
    subtasks: [
      { title: 'Photograph routing and hardware before teardown' },
      { title: 'Remove and inspect friction components' },
      { title: 'Inspect rotor/drum, hose, seals, and bearings' },
      { title: 'Clean and install replacement parts' },
      { title: 'Torque fasteners to specification' },
      { title: 'Bleed, adjust, and verify pedal feel' },
    ],
    materials: [
      { name: 'Friction hardware', quantity: 1, unit: 'set', procurement: 'needed' },
      { name: 'Brake cleaner', quantity: 1, unit: 'can', procurement: 'needed' },
      { name: 'Brake fluid', quantity: 1, unit: 'qt', procurement: 'needed' },
    ],
    builtIn: true,
  },
  {
    id: 'template-first-start',
    name: 'First engine start',
    description: 'Prepare a fresh or long-dormant engine for a controlled first fire.',
    priority: 'high',
    subtasks: [
      { title: 'Verify fluids and prime the oiling system' },
      { title: 'Check fuel system for leaks' },
      { title: 'Set static timing and verify firing order' },
      { title: 'Stage extinguisher, gauges, and a helper' },
      { title: 'Start and monitor oil pressure and temperature' },
      { title: 'Shut down, inspect, and record findings' },
    ],
    materials: [],
    builtIn: true,
  },
  {
    id: 'template-shakedown',
    name: 'Post-repair shakedown',
    description: 'Make the first test drive deliberate and capture the follow-up work.',
    priority: 'medium',
    subtasks: [
      { title: 'Static safety inspection' },
      { title: 'Low-speed function check' },
      { title: 'Short road test while monitoring gauges' },
      { title: 'Re-check leaks, temperatures, and fasteners' },
      { title: 'Write down every noise or follow-up item' },
    ],
    materials: [],
    builtIn: true,
  },
];

// Copy reusable instructions and part details explicitly. Dates, people,
// dependencies, comments and photos belong to the original work order.
export function taskToTemplate(task) {
  return {
    id: makeId('template'),
    name: task.title.trim(),
    description: task.description?.trim() || '',
    priority: task.priority || 'medium',
    subtasks: (task.subtasks || []).map((subtask) => ({
      title: subtask.title,
      notes: subtask.notes || '',
    })),
    materials: (task.materials || []).map((part) => ({
      ...normalizePart(part),
      id: undefined,
      procurement: 'needed',
      purchased: false,
    })),
    createdAt: new Date().toISOString(),
    builtIn: false,
  };
}

// Generate IDs for every use, including the nested rows. Reusing part IDs
// would cause reassignment or deletion to affect other copies of this job.
export function instantiateTemplate(template) {
  const now = new Date().toISOString();
  return {
    id: makeId('task'),
    title: template.name,
    description: template.description || '',
    status: 'todo',
    priority: template.priority || 'medium',
    dueDate: '',
    assigneeId: '',
    blockedBy: [],
    subtasks: (template.subtasks || []).map((subtask) => normalizeSubtask({
      ...subtask,
      id: makeId('step'),
      done: false,
      dueDate: '',
    })),
    materials: (template.materials || []).map((part) => normalizePart({
      ...part,
      id: makeId('material'),
      procurement: 'needed',
      purchased: false,
    })),
    comments: [],
    photos: [],
    createdAt: now,
    updatedAt: now,
  };
}
