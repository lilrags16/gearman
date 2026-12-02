import { describe, expect, it } from 'vitest';
import {
  getBlockingTasks,
  isTaskBlocked,
  moveListItem,
  normalizePart,
  normalizeSubtask,
  partProcurementStatus,
  projectMetrics,
  projectParts,
  wouldCreateCycle,
} from './utils';

const tasks = [
  { id: 'a', status: 'todo', blockedBy: ['b'], materials: [] },
  { id: 'b', status: 'in-progress', blockedBy: ['c'], materials: [] },
  {
    id: 'c',
    status: 'done',
    blockedBy: [],
    materials: [{ id: 'part-c', name: 'Hose', quantity: 2, cost: 5, purchased: true }],
  },
];

describe('dependency helpers', () => {
  it('marks tasks blocked only by unfinished dependencies', () => {
    expect(isTaskBlocked(tasks[0], tasks)).toBe(true);
    expect(isTaskBlocked(tasks[1], tasks)).toBe(false);
    expect(getBlockingTasks(tasks[0], tasks).map((task) => task.id)).toEqual(['b']);
  });

  it('detects dependency cycles', () => {
    expect(wouldCreateCycle(tasks, 'c', 'a')).toBe(true);
    expect(wouldCreateCycle(tasks, 'a', 'c')).toBe(false);
  });
});

describe('project metrics', () => {
  it('summarizes progress, blockers, and material cost', () => {
    expect(projectMetrics({ tasks })).toMatchObject({
      total: 3,
      complete: 1,
      blocked: 1,
      ready: 1,
      percent: 33,
      materialTotal: 10,
      purchasedTotal: 10,
      receivedCount: 1,
      neededCount: 0,
    });
  });

  it('includes unassigned parts and procurement totals', () => {
    const project = {
      tasks,
      unassignedMaterials: [
        { id: 'part-u', name: 'Clamp', quantity: 4, cost: 2, procurement: 'needed' },
        { id: 'part-o', name: 'Hose', quantity: 1, cost: 25, procurement: 'ordered' },
      ],
    };
    expect(projectMetrics(project)).toMatchObject({
      partCount: 3,
      neededCount: 1,
      orderedCount: 1,
      receivedCount: 1,
      neededTotal: 8,
      orderedTotal: 25,
      purchasedTotal: 10,
      materialTotal: 43,
    });
    expect(projectParts(project)).toHaveLength(3);
  });
});

describe('part normalization', () => {
  it('migrates the legacy purchased flag to procurement state', () => {
    expect(partProcurementStatus({ purchased: true })).toBe('received');
    expect(partProcurementStatus({ purchased: false })).toBe('needed');
    expect(normalizePart({ purchased: true })).toMatchObject({
      procurement: 'received',
      purchased: true,
      unit: 'ea',
    });
  });
});

describe('subtask helpers', () => {
  it('upgrades legacy checklist rows with detail fields', () => {
    expect(normalizeSubtask({ id: 'step-1', title: 'Bleed brakes', done: true })).toEqual({
      id: 'step-1',
      title: 'Bleed brakes',
      done: true,
      notes: '',
      dueDate: '',
    });
  });

  it('moves a subtask without mutating the original list', () => {
    const original = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    expect(moveListItem(original, 'b', -1).map((item) => item.id)).toEqual(['b', 'a', 'c']);
    expect(original.map((item) => item.id)).toEqual(['a', 'b', 'c']);
    expect(moveListItem(original, 'a', -1)).toBe(original);
  });
});
