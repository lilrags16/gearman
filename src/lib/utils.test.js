import { describe, expect, it } from 'vitest';
import {
  getBlockingTasks,
  isTaskBlocked,
  projectMetrics,
  wouldCreateCycle,
} from './utils';

const tasks = [
  { id: 'a', status: 'todo', blockedBy: ['b'], materials: [] },
  { id: 'b', status: 'in-progress', blockedBy: ['c'], materials: [] },
  {
    id: 'c',
    status: 'done',
    blockedBy: [],
    materials: [{ quantity: 2, cost: 5, purchased: true }],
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
    });
  });
});
