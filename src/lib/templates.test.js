import { describe, expect, it } from 'vitest';
import { instantiateTemplate, taskToTemplate } from './templates';

describe('task templates', () => {
  it('keeps the repeatable plan without carrying task history or completion state', () => {
    const template = taskToTemplate({
      title: '  Rebuild carburetor  ',
      description: 'Bench rebuild',
      priority: 'high',
      subtasks: [{ id: 'old-step', title: 'Clean jets', done: true, notes: 'Use soft wire' }],
      materials: [{ id: 'old-part', name: 'Rebuild kit', procurement: 'received', purchased: true }],
      comments: [{ id: 'comment', text: 'Old note' }],
      photos: [{ id: 'photo', dataUrl: 'data:image/jpeg;base64,old' }],
    });

    expect(template).toMatchObject({
      name: 'Rebuild carburetor',
      priority: 'high',
      builtIn: false,
      subtasks: [{ title: 'Clean jets', notes: 'Use soft wire' }],
      materials: [{ name: 'Rebuild kit', procurement: 'needed', purchased: false }],
    });
    expect(template).not.toHaveProperty('comments');
    expect(template).not.toHaveProperty('photos');
  });

  it('creates a fresh work order with fresh checklist and part identifiers', () => {
    const template = {
      name: 'Brake service',
      description: 'One corner',
      priority: 'high',
      subtasks: [{ id: 'template-step', title: 'Inspect hose', done: true }],
      materials: [{ id: 'template-part', name: 'Pads', procurement: 'received' }],
    };
    const task = instantiateTemplate(template);

    expect(task).toMatchObject({
      title: 'Brake service',
      status: 'todo',
      assigneeId: '',
      blockedBy: [],
      comments: [],
      photos: [],
    });
    expect(task.id).toMatch(/^task-/);
    expect(task.subtasks[0]).toMatchObject({ title: 'Inspect hose', done: false, dueDate: '' });
    expect(task.subtasks[0].id).not.toBe('template-step');
    expect(task.materials[0]).toMatchObject({ name: 'Pads', procurement: 'needed', purchased: false });
    expect(task.materials[0].id).not.toBe('template-part');
  });
});
