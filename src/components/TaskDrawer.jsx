import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Camera,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  ClipboardList,
  CopyPlus,
  FileText,
  GripVertical,
  ImagePlus,
  Link2,
  ListChecks,
  LockKeyhole,
  MessageSquare,
  Package,
  Plus,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import {
  compressImage,
  formatDate,
  formatMoney,
  getBlockingTasks,
  isTaskBlocked,
  makeId,
  moveListItem,
  normalizePart,
  normalizeSubtask,
  relativeTime,
  wouldCreateCycle,
} from '../lib/utils';

const TABS = [
  { id: 'plan', label: 'Plan', icon: ClipboardList },
  { id: 'parts', label: 'Parts', icon: Package },
  { id: 'photos', label: 'Photos', icon: Camera },
  { id: 'notes', label: 'Notes', icon: MessageSquare },
];

function newTask() {
  const now = new Date().toISOString();
  return {
    id: makeId('task'),
    title: '',
    description: '',
    status: 'todo',
    priority: 'medium',
    dueDate: '',
    assigneeId: '',
    blockedBy: [],
    subtasks: [],
    materials: [],
    comments: [],
    photos: [],
    createdAt: now,
    updatedAt: now,
  };
}

// Changes across all four tabs stay in a draft until Add task or Save work.
// Normalize older checklist and part records without mutating the saved task.
function cloneTask(task) {
  const cloned = structuredClone(task || newTask());
  cloned.subtasks = (cloned.subtasks || []).map(normalizeSubtask);
  cloned.materials = (cloned.materials || []).map(normalizePart);
  return cloned;
}

export default function TaskDrawer({
  task,
  tasks,
  isNew,
  members,
  currentUser,
  onClose,
  onSave,
  onDelete,
  onSaveTemplate,
}) {
  const [draft, setDraft] = useState(() => cloneTask(task));
  const [tab, setTab] = useState('plan');
  const [newStep, setNewStep] = useState('');
  const [stepError, setStepError] = useState('');
  const [showCompletedSteps, setShowCompletedSteps] = useState(true);
  const [expandedSteps, setExpandedSteps] = useState(() => new Set());
  const [draggedStepId, setDraggedStepId] = useState('');
  const [dropTargetStepId, setDropTargetStepId] = useState('');
  const [newComment, setNewComment] = useState('');
  const [photoError, setPhotoError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const fileInput = useRef(null);

  useEffect(() => {
    setDraft(cloneTask(task));
    setTab('plan');
    setNewStep('');
    setStepError('');
    setShowCompletedSteps(true);
    setExpandedSteps(new Set());
    setDraggedStepId('');
    setDropTargetStepId('');
    setConfirmDelete(false);
  }, [task?.id, isNew]);

  useEffect(() => {
    const handleKey = (event) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', handleKey);
    document.body.classList.add('drawer-open');
    return () => {
      window.removeEventListener('keydown', handleKey);
      document.body.classList.remove('drawer-open');
    };
  }, [onClose]);

  // Use the draft in place of its saved version so dependency choices
  // and the blocked warning respond immediately to unsaved edits.
  const taskListWithDraft = useMemo(
    () => [...tasks.filter((candidate) => candidate.id !== draft.id), draft],
    [tasks, draft],
  );
  const blocked = isTaskBlocked(draft, taskListWithDraft);
  const blockers = getBlockingTasks(draft, taskListWithDraft);
  const dependencyCandidates = tasks.filter(
    (candidate) =>
      candidate.id !== draft.id &&
      !wouldCreateCycle(taskListWithDraft, draft.id, candidate.id),
  );
  const partsTotal = draft.materials.reduce(
    (total, material) =>
      total + Number(material.quantity || 0) * Number(material.cost || 0),
    0,
  );
  const completedStepCount = draft.subtasks.filter((step) => step.done).length;
  const incompleteStepCount = draft.subtasks.length - completedStepCount;
  const stepPercent = draft.subtasks.length
    ? Math.round((completedStepCount / draft.subtasks.length) * 100)
    : 0;

  const update = (field, value) => setDraft((current) => ({ ...current, [field]: value }));

  const updateCollectionItem = (field, id, values) => {
    setDraft((current) => ({
      ...current,
      [field]: current[field].map((item) => (item.id === id ? { ...item, ...values } : item)),
    }));
  };

  const removeCollectionItem = (field, id) => {
    setDraft((current) => ({
      ...current,
      [field]: current[field].filter((item) => item.id !== id),
    }));
  };

  const addStep = () => {
    const titles = newStep
      .split(/\r?\n/)
      .map((title) => title.trim())
      .filter(Boolean);
    if (!titles.length) return;
    // Accept as many nonempty lines as fit and tell the user about any
    // truncation. Hidden completed rows still count toward the limit.
    const available = Math.max(0, 75 - draft.subtasks.length);
    if (!available) {
      setStepError('This task already has the maximum of 75 subtasks.');
      return;
    }
    const accepted = titles.slice(0, available);
    const additions = accepted.map((title) => normalizeSubtask({
      id: makeId('step'),
      title,
    }));
    update('subtasks', [...draft.subtasks, ...additions]);
    setNewStep('');
    setStepError(titles.length > available
      ? `Added ${available} subtasks. This task can hold up to 75.`
      : '');
  };

  const moveStep = (stepId, direction) => {
    setDraft((current) => ({
      ...current,
      subtasks: moveListItem(current.subtasks, stepId, direction),
    }));
  };

  const moveStepTo = (sourceId, targetId) => {
    if (!sourceId || !targetId || sourceId === targetId) return;
    setDraft((current) => {
      const sourceIndex = current.subtasks.findIndex((step) => step.id === sourceId);
      if (sourceIndex < 0) return current;
      const reordered = [...current.subtasks];
      const [source] = reordered.splice(sourceIndex, 1);
      // Resolve the drop target after removal so downward drags still
      // insert immediately before the target. Hidden rows keep their order.
      const targetIndex = reordered.findIndex((step) => step.id === targetId);
      if (targetIndex < 0) return current;
      reordered.splice(targetIndex, 0, source);
      return { ...current, subtasks: reordered };
    });
  };

  const removeStep = (stepId) => {
    removeCollectionItem('subtasks', stepId);
    setExpandedSteps((current) => {
      const next = new Set(current);
      next.delete(stepId);
      return next;
    });
  };

  const toggleStepDetails = (stepId) => {
    setExpandedSteps((current) => {
      const next = new Set(current);
      if (next.has(stepId)) next.delete(stepId);
      else next.add(stepId);
      return next;
    });
  };

  const markAllSteps = (done) => {
    setDraft((current) => ({
      ...current,
      subtasks: current.subtasks.map((step) => ({ ...step, done })),
    }));
    if (!done) setShowCompletedSteps(true);
  };

  const addMaterial = () => {
    update('materials', [
      ...draft.materials,
      normalizePart({ id: makeId('material') }),
    ]);
  };

  const addComment = (event) => {
    event.preventDefault();
    const text = newComment.trim();
    if (!text) return;
    update('comments', [
      ...draft.comments,
      {
        id: makeId('comment'),
        author: currentUser.displayName,
        authorId: currentUser.id,
        text,
        createdAt: new Date().toISOString(),
      },
    ]);
    setNewComment('');
  };

  const addPhotos = async (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length) return;
    if (draft.photos.length + files.length > 12) {
      setPhotoError('Keep it to 12 photos per task so the project stays quick to load.');
      return;
    }
    setPhotoError('');
    setUploading(true);
    try {
      const photos = [];
      for (const file of files) {
        const dataUrl = await compressImage(file);
        photos.push({
          id: makeId('photo'),
          name: file.name,
          dataUrl,
          createdAt: new Date().toISOString(),
        });
      }
      setDraft((current) => ({ ...current, photos: [...current.photos, ...photos] }));
    } catch (error) {
      setPhotoError(error.message || 'One of those photos could not be added.');
    } finally {
      setUploading(false);
    }
  };

  const toggleDependency = (dependencyId) => {
    update(
      'blockedBy',
      draft.blockedBy.includes(dependencyId)
        ? draft.blockedBy.filter((id) => id !== dependencyId)
        : [...draft.blockedBy, dependencyId],
    );
  };

  const save = () => {
    if (!draft.title.trim()) return;
    onSave({
      ...draft,
      title: draft.title.trim(),
      description: draft.description.trim(),
      subtasks: draft.subtasks
        .map((step) => normalizeSubtask({
          ...step,
          title: step.title.trim(),
          notes: step.notes.trim(),
        }))
        .filter((step) => step.title),
      updatedAt: new Date().toISOString(),
    });
  };

  return (
    <>
      <button className="drawer-scrim" onClick={onClose} aria-label="Close task" />
      <aside className="task-drawer" role="dialog" aria-modal="true" aria-labelledby="task-drawer-title">
        <header className="task-drawer__header">
          <div>
            <span className="eyebrow">{isNew ? 'New task' : 'Work order'}</span>
            <h2 id="task-drawer-title">{isNew ? 'Add a job' : draft.title || 'Untitled task'}</h2>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={21} /></button>
        </header>

        <nav className="drawer-tabs" aria-label="Task details">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              className={tab === id ? 'drawer-tab drawer-tab--active' : 'drawer-tab'}
              onClick={() => setTab(id)}
            >
              <Icon size={16} />
              {label}
              {id === 'parts' && draft.materials.length > 0 && <span>{draft.materials.length}</span>}
              {id === 'photos' && draft.photos.length > 0 && <span>{draft.photos.length}</span>}
              {id === 'notes' && draft.comments.length > 0 && <span>{draft.comments.length}</span>}
            </button>
          ))}
        </nav>

        <div className="task-drawer__content">
          {tab === 'plan' && (
            <div className="drawer-section-stack">
              <label className="field field--prominent">
                <span>Task name</span>
                <input
                  autoFocus={isNew}
                  value={draft.title}
                  onChange={(event) => update('title', event.target.value)}
                  placeholder="What needs doing?"
                />
              </label>
              <label className="field">
                <span>Shop notes</span>
                <textarea
                  value={draft.description}
                  onChange={(event) => update('description', event.target.value)}
                  placeholder="Measurements, specs, or the plan of attack…"
                  rows="4"
                />
              </label>

              <div className="field-row field-row--four">
                <div className="field">
                  <span>Status</span>
                  <div className="select-wrap">
                    <select value={draft.status} onChange={(event) => update('status', event.target.value)}>
                      <option value="todo">To do</option>
                      <option value="in-progress">In progress</option>
                      <option value="done">Done</option>
                    </select>
                    <ChevronDown size={15} />
                  </div>
                </div>
                <div className="field">
                  <span>Priority</span>
                  <div className="select-wrap">
                    <select value={draft.priority} onChange={(event) => update('priority', event.target.value)}>
                      <option value="high">High</option>
                      <option value="medium">Medium</option>
                      <option value="low">Low</option>
                    </select>
                    <ChevronDown size={15} />
                  </div>
                </div>
                <label className="field">
                  <span>Due date</span>
                  <input type="date" value={draft.dueDate} onChange={(event) => update('dueDate', event.target.value)} />
                </label>
                <div className="field">
                  <span>Assigned to</span>
                  <div className="select-wrap">
                    <select value={draft.assigneeId || ''} onChange={(event) => update('assigneeId', event.target.value)}>
                      <option value="">Unassigned</option>
                      {(members || []).map((member) => (
                        <option key={member.id} value={member.id}>{member.displayName}{member.id === currentUser.id ? ' (you)' : ''}</option>
                      ))}
                    </select>
                    <ChevronDown size={15} />
                  </div>
                </div>
              </div>

              <section className="editor-block">
                <div className="editor-block__title">
                  <div>
                    <span className="editor-block__icon"><Link2 size={17} /></span>
                    <div>
                      <h3>Dependencies</h3>
                      <p>Keep this job locked until another one is finished.</p>
                    </div>
                  </div>
                  {blocked && <span className="blocked-pill"><LockKeyhole size={13} /> Blocked now</span>}
                </div>
                {dependencyCandidates.length ? (
                  <div className="dependency-list">
                    {dependencyCandidates.map((candidate) => {
                      const selected = draft.blockedBy.includes(candidate.id);
                      return (
                        <label key={candidate.id} className={selected ? 'dependency dependency--selected' : 'dependency'}>
                          <input
                            type="checkbox"
                            checked={selected}
                            onChange={() => toggleDependency(candidate.id)}
                          />
                          <span className="custom-check">{selected && <Check size={13} />}</span>
                          <span>
                            <strong>{candidate.title}</strong>
                            <small>{candidate.status === 'done' ? 'Already complete' : 'Must be completed first'}</small>
                          </span>
                          {candidate.status === 'done' && <CheckCircle2 className="dependency__done" size={17} />}
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <p className="inline-empty">Add another task before setting a dependency.</p>
                )}
                {blockers.length > 0 && (
                  <div className="blocker-callout">
                    <AlertCircle size={16} />
                    Waiting for {blockers.map((item) => item.title).join(' and ')}.
                  </div>
                )}
              </section>

              <section className="editor-block subtask-workbench">
                <div className="editor-block__title subtask-heading">
                  <div>
                    <span className="editor-block__icon"><ListChecks size={18} /></span>
                    <div>
                      <h3>Subtasks</h3>
                      <p>Build an ordered checklist with notes and target dates.</p>
                    </div>
                  </div>
                  {draft.subtasks.length > 0 && (
                    <div className="subtask-heading__progress" aria-label={`${completedStepCount} of ${draft.subtasks.length} subtasks complete`}>
                      <strong>{completedStepCount}/{draft.subtasks.length}</strong>
                      <span>{stepPercent}%</span>
                    </div>
                  )}
                </div>

                {draft.subtasks.length > 0 && (
                  <div className="subtask-overview">
                    <div className="subtask-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={stepPercent}>
                      <span style={{ width: `${stepPercent}%` }} />
                    </div>
                    <div className="subtask-overview__controls">
                      {completedStepCount > 0 && (
                        <button type="button" onClick={() => setShowCompletedSteps((value) => !value)}>
                          {showCompletedSteps ? 'Hide completed' : `Show ${completedStepCount} completed`}
                        </button>
                      )}
                      <button type="button" onClick={() => markAllSteps(incompleteStepCount > 0)}>
                        {incompleteStepCount > 0 ? 'Mark all done' : 'Reopen all'}
                      </button>
                    </div>
                  </div>
                )}

                {draft.status === 'done' && incompleteStepCount > 0 && (
                  <div className="subtask-parent-warning">
                    <AlertCircle size={16} />
                    This task is marked done, but {incompleteStepCount} {incompleteStepCount === 1 ? 'subtask is' : 'subtasks are'} still open.
                  </div>
                )}

                <div className="subtask-list">
                  {draft.subtasks.map((step, index) => {
                    if (step.done && !showCompletedSteps) return null;
                    const expanded = expandedSteps.has(step.id);
                    return (
                      <article
                        className={`subtask-item ${step.done ? 'subtask-item--done' : ''} ${draggedStepId === step.id ? 'subtask-item--dragging' : ''} ${dropTargetStepId === step.id ? 'subtask-item--drop-target' : ''}`}
                        key={step.id}
                        onDragOver={(event) => {
                          if (!draggedStepId || draggedStepId === step.id) return;
                          event.preventDefault();
                          event.dataTransfer.dropEffect = 'move';
                          setDropTargetStepId(step.id);
                        }}
                        onDragLeave={(event) => {
                          if (!event.currentTarget.contains(event.relatedTarget)) setDropTargetStepId('');
                        }}
                        onDrop={(event) => {
                          event.preventDefault();
                          moveStepTo(event.dataTransfer.getData('text/plain') || draggedStepId, step.id);
                          setDraggedStepId('');
                          setDropTargetStepId('');
                        }}
                      >
                        <div className="subtask-item__main">
                          <span
                            className="subtask-grip"
                            draggable
                            title="Drag to reorder"
                            onDragStart={(event) => {
                              event.dataTransfer.effectAllowed = 'move';
                              event.dataTransfer.setData('text/plain', step.id);
                              setDraggedStepId(step.id);
                            }}
                            onDragEnd={() => {
                              setDraggedStepId('');
                              setDropTargetStepId('');
                            }}
                          >
                            <GripVertical size={17} aria-hidden="true" />
                          </span>
                          <button
                            type="button"
                            className="subtask-toggle"
                            onClick={() => updateCollectionItem('subtasks', step.id, { done: !step.done })}
                            aria-label={step.done ? `Reopen ${step.title || 'subtask'}` : `Complete ${step.title || 'subtask'}`}
                          >
                            {step.done ? <Check size={15} /> : <Circle size={18} />}
                          </button>
                          <div className="subtask-item__copy">
                            <input
                              value={step.title}
                              maxLength="180"
                              onChange={(event) => updateCollectionItem('subtasks', step.id, { title: event.target.value })}
                              onKeyDown={(event) => {
                                if (event.altKey && event.key === 'ArrowUp') {
                                  event.preventDefault();
                                  moveStep(step.id, -1);
                                }
                                if (event.altKey && event.key === 'ArrowDown') {
                                  event.preventDefault();
                                  moveStep(step.id, 1);
                                }
                              }}
                              aria-label="Subtask title"
                            />
                            {(step.dueDate || step.notes) && (
                              <div className="subtask-item__meta">
                                {step.dueDate && <span><CalendarDays size={13} /> Due {formatDate(step.dueDate)}</span>}
                                {step.notes && <span><FileText size={13} /> Notes added</span>}
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            className={`subtask-detail-toggle ${expanded ? 'subtask-detail-toggle--open' : ''}`}
                            onClick={() => toggleStepDetails(step.id)}
                            aria-expanded={expanded}
                            aria-label={`${expanded ? 'Hide' : 'Show'} details for ${step.title || 'subtask'}`}
                          >
                            {expanded ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
                          </button>
                          <div className="subtask-item__actions" aria-label={`Reorder or remove ${step.title || 'subtask'}`}>
                            <button type="button" onClick={() => moveStep(step.id, -1)} disabled={index === 0} aria-label="Move subtask up" title="Move up"><ArrowUp size={15} /></button>
                            <button type="button" onClick={() => moveStep(step.id, 1)} disabled={index === draft.subtasks.length - 1} aria-label="Move subtask down" title="Move down"><ArrowDown size={15} /></button>
                            <button type="button" className="subtask-remove" onClick={() => removeStep(step.id)} aria-label={`Remove ${step.title || 'subtask'}`} title="Remove subtask"><Trash2 size={15} /></button>
                          </div>
                        </div>

                        {expanded && (
                          <div className="subtask-item__details">
                            <label className="field">
                              <span>Subtask notes</span>
                              <textarea
                                value={step.notes}
                                maxLength="1000"
                                rows="2"
                                onChange={(event) => updateCollectionItem('subtasks', step.id, { notes: event.target.value })}
                                placeholder="Specs, measurements, or what to check…"
                              />
                            </label>
                            <label className="field subtask-date-field">
                              <span>Target date</span>
                              <input type="date" value={step.dueDate} onChange={(event) => updateCollectionItem('subtasks', step.id, { dueDate: event.target.value })} />
                            </label>
                          </div>
                        )}
                      </article>
                    );
                  })}

                  {!draft.subtasks.length && (
                    <div className="subtask-empty">
                      <ListChecks size={22} />
                      <div><strong>No subtasks yet</strong><span>Start with the first concrete move in this job.</span></div>
                    </div>
                  )}
                  {!showCompletedSteps && completedStepCount === draft.subtasks.length && draft.subtasks.length > 0 && (
                    <p className="subtask-hidden-note">All {completedStepCount} completed subtasks are hidden.</p>
                  )}
                </div>

                <div className="subtask-composer">
                  <div className="subtask-composer__field">
                    <Plus size={18} />
                    <textarea
                      value={newStep}
                      rows="1"
                      maxLength="5000"
                      onChange={(event) => {
                        setNewStep(event.target.value);
                        if (stepError) setStepError('');
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' && !event.shiftKey) {
                          event.preventDefault();
                          addStep();
                        }
                      }}
                      placeholder="Add a subtask, or paste a list"
                      aria-label="New subtask titles"
                    />
                    <button type="button" onClick={addStep} disabled={!newStep.trim()}>Add</button>
                  </div>
                  <small>Enter adds · Shift+Enter starts another line · Paste multiple lines to add a batch</small>
                  {stepError && <p className="subtask-error" role="alert">{stepError}</p>}
                </div>
              </section>
            </div>
          )}

          {tab === 'parts' && (
            <div className="drawer-section-stack">
              <div className="tab-intro">
                <div>
                  <span className="eyebrow">Parts & materials</span>
                  <h3>Everything this job needs</h3>
                  <p>Track what is on hand and what still needs a parts run.</p>
                </div>
                <div className="parts-total"><span>Estimated</span><strong>{formatMoney(partsTotal)}</strong></div>
              </div>

              <div className="material-editor">
                {draft.materials.map((material) => (
                  <div className="material-card" key={material.id}>
                    <div className="material-card__head">
                      <label className="part-status-field">
                        <span>Procurement</span>
                        <div className={`part-status-select part-status-select--${material.procurement}`}>
                          <select
                            value={material.procurement}
                            onChange={(event) => updateCollectionItem('materials', material.id, {
                              procurement: event.target.value,
                              purchased: event.target.value === 'received',
                            })}
                            aria-label={`Procurement status for ${material.name || 'part'}`}
                          >
                            <option value="needed">Need to buy</option>
                            <option value="ordered">Ordered</option>
                            <option value="received">On hand</option>
                          </select>
                          <ChevronDown size={14} />
                        </div>
                      </label>
                      <button className="row-remove" onClick={() => removeCollectionItem('materials', material.id)} aria-label="Remove material">
                        <Trash2 size={16} />
                      </button>
                    </div>
                    <label className="field material-card__name">
                      <span>Part or material</span>
                      <input
                        value={material.name}
                        onChange={(event) => updateCollectionItem('materials', material.id, { name: event.target.value })}
                        placeholder="e.g. Upper radiator hose"
                      />
                    </label>
                    <div className="field-row material-card__identity">
                      <label className="field">
                        <span>Part number / SKU</span>
                        <input
                          value={material.partNumber}
                          onChange={(event) => updateCollectionItem('materials', material.id, { partNumber: event.target.value })}
                          placeholder="Optional"
                        />
                      </label>
                      <label className="field">
                        <span>Supplier</span>
                        <input
                          value={material.supplier}
                          onChange={(event) => updateCollectionItem('materials', material.id, { supplier: event.target.value })}
                          placeholder="Store or vendor"
                        />
                      </label>
                    </div>
                    <div className="field-row material-card__numbers">
                      <label className="field">
                        <span>Quantity</span>
                        <input
                          type="number"
                          min="0"
                          step="0.1"
                          value={material.quantity}
                          onChange={(event) => updateCollectionItem('materials', material.id, { quantity: event.target.value })}
                        />
                      </label>
                      <label className="field">
                        <span>Unit</span>
                        <input
                          value={material.unit}
                          onChange={(event) => updateCollectionItem('materials', material.id, { unit: event.target.value })}
                          placeholder="ea"
                        />
                      </label>
                      <label className="field">
                        <span>Each</span>
                        <div className="money-input">
                          <span>$</span>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={material.cost}
                            onChange={(event) => updateCollectionItem('materials', material.id, { cost: event.target.value })}
                            placeholder="0.00"
                          />
                        </div>
                      </label>
                    </div>
                    <label className="field material-card__source">
                      <span>Purchase link</span>
                      <input
                        type="url"
                        value={material.sourceUrl}
                        onChange={(event) => updateCollectionItem('materials', material.id, { sourceUrl: event.target.value })}
                        placeholder="https://…"
                      />
                    </label>
                    <label className="field material-card__details">
                      <span>Fitment / details</span>
                      <textarea
                        value={material.details}
                        onChange={(event) => updateCollectionItem('materials', material.id, { details: event.target.value })}
                        placeholder="Measurements, color, fitment, alternate part numbers…"
                        rows="2"
                      />
                    </label>
                  </div>
                ))}
                <button className="add-card" onClick={addMaterial}>
                  <span><Plus size={19} /></span>
                  <strong>Add a part or material</strong>
                  <small>Details, supplier, cost, and procurement status</small>
                </button>
              </div>
            </div>
          )}

          {tab === 'photos' && (
            <div className="drawer-section-stack">
              <div className="tab-intro">
                <div>
                  <span className="eyebrow">Build photos</span>
                  <h3>Keep the before, during, and after</h3>
                  <p>Photos are resized and saved with this project.</p>
                </div>
              </div>
              <input
                ref={fileInput}
                className="visually-hidden"
                type="file"
                accept="image/*"
                multiple
                onChange={addPhotos}
              />
              <button className="photo-drop" onClick={() => fileInput.current?.click()} disabled={uploading}>
                <span><ImagePlus size={24} /></span>
                <strong>{uploading ? 'Tucking those photos away…' : 'Add photos'}</strong>
                <small>JPG, PNG, or WebP · up to 12</small>
              </button>
              {photoError && <div className="form-error"><AlertCircle size={16} /> {photoError}</div>}
              {draft.photos.length > 0 ? (
                <div className="photo-grid">
                  {draft.photos.map((photo) => (
                    <figure key={photo.id}>
                      <img src={photo.dataUrl} alt={photo.name || 'Task photo'} />
                      <figcaption>
                        <span title={photo.name}>{photo.name}</span>
                        <button onClick={() => removeCollectionItem('photos', photo.id)} aria-label="Remove photo"><Trash2 size={15} /></button>
                      </figcaption>
                    </figure>
                  ))}
                </div>
              ) : (
                <div className="inline-empty inline-empty--large">No grease-stained evidence yet.</div>
              )}
            </div>
          )}

          {tab === 'notes' && (
            <div className="drawer-section-stack notes-tab">
              <div className="tab-intro">
                <div>
                  <span className="eyebrow">Shop log</span>
                  <h3>Leave a trail for future you</h3>
                  <p>Record measurements, discoveries, and what to try next.</p>
                </div>
              </div>
              <div className="comment-list">
                {draft.comments.length ? (
                  draft.comments.map((comment) => (
                    <article className="comment" key={comment.id}>
                      <div className="comment__avatar">{comment.author?.charAt(0) || '?'}</div>
                      <div>
                        <header><strong>{comment.author}</strong><span>{relativeTime(comment.createdAt)}</span></header>
                        <p>{comment.text}</p>
                      </div>
                      <button className="row-remove" onClick={() => removeCollectionItem('comments', comment.id)} aria-label="Remove note"><X size={15} /></button>
                    </article>
                  ))
                ) : (
                  <div className="inline-empty inline-empty--large">No notes yet. Add the first one below.</div>
                )}
              </div>
              <form className="comment-composer" onSubmit={addComment}>
                <textarea
                  value={newComment}
                  onChange={(event) => setNewComment(event.target.value)}
                  placeholder="What did you find?"
                  rows="3"
                />
                <button type="submit" disabled={!newComment.trim()}><Send size={16} /> Add note</button>
              </form>
            </div>
          )}
        </div>

        <footer className="task-drawer__footer">
          <div className="task-drawer__secondary-actions">
            {!isNew && (
              confirmDelete ? (
                <div className="drawer-delete-confirm">
                  <span>Delete this task?</span>
                  <button onClick={() => onDelete(draft.id)}>Delete</button>
                  <button onClick={() => setConfirmDelete(false)}>Cancel</button>
                </div>
              ) : (
                <button className="btn btn--danger-ghost" onClick={() => setConfirmDelete(true)} aria-label="Delete task">
                  <Trash2 size={17} /><span>Delete</span>
                </button>
              )
            )}
            <button className="btn btn--ghost save-template-button" onClick={() => onSaveTemplate(draft)} disabled={!draft.title.trim()}>
              <CopyPlus size={17} /> Save template
            </button>
          </div>
          <div className="task-drawer__actions">
            <button className="btn btn--ghost" onClick={onClose}>Cancel</button>
            <button className="btn btn--primary" onClick={save} disabled={!draft.title.trim()}>
              {draft.status === 'done' && <Check size={17} />}
              {isNew ? 'Add task' : 'Save work'}
            </button>
          </div>
        </footer>
      </aside>
    </>
  );
}
