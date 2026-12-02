import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  Circle,
  ClipboardList,
  ImagePlus,
  Link2,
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
  formatMoney,
  getBlockingTasks,
  isTaskBlocked,
  makeId,
  normalizePart,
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
    blockedBy: [],
    subtasks: [],
    materials: [],
    comments: [],
    photos: [],
    createdAt: now,
    updatedAt: now,
  };
}

function cloneTask(task) {
  const cloned = structuredClone(task || newTask());
  cloned.materials = (cloned.materials || []).map(normalizePart);
  return cloned;
}

export default function TaskDrawer({ task, tasks, isNew, onClose, onSave, onDelete }) {
  const [draft, setDraft] = useState(() => cloneTask(task));
  const [tab, setTab] = useState('plan');
  const [newStep, setNewStep] = useState('');
  const [newComment, setNewComment] = useState('');
  const [photoError, setPhotoError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const fileInput = useRef(null);

  useEffect(() => {
    setDraft(cloneTask(task));
    setTab('plan');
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
    const title = newStep.trim();
    if (!title) return;
    update('subtasks', [...draft.subtasks, { id: makeId('step'), title, done: false }]);
    setNewStep('');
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
        author: 'You',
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

              <div className="field-row field-row--three">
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

              <section className="editor-block">
                <div className="editor-block__title">
                  <div>
                    <span className="editor-block__icon"><CheckCircle2 size={17} /></span>
                    <div>
                      <h3>Steps</h3>
                      <p>Break the job into bite-size work.</p>
                    </div>
                  </div>
                  {draft.subtasks.length > 0 && (
                    <strong className="step-count">
                      {draft.subtasks.filter((step) => step.done).length}/{draft.subtasks.length}
                    </strong>
                  )}
                </div>
                <div className="step-list">
                  {draft.subtasks.map((step) => (
                    <div className={`step-row ${step.done ? 'step-row--done' : ''}`} key={step.id}>
                      <button
                        className="step-toggle"
                        onClick={() => updateCollectionItem('subtasks', step.id, { done: !step.done })}
                        aria-label={step.done ? 'Mark step unfinished' : 'Complete step'}
                      >
                        {step.done ? <Check size={14} /> : <Circle size={16} />}
                      </button>
                      <input
                        value={step.title}
                        onChange={(event) => updateCollectionItem('subtasks', step.id, { title: event.target.value })}
                        aria-label="Step title"
                      />
                      <button className="row-remove" onClick={() => removeCollectionItem('subtasks', step.id)} aria-label="Remove step">
                        <X size={16} />
                      </button>
                    </div>
                  ))}
                  <div className="add-inline">
                    <Plus size={16} />
                    <input
                      value={newStep}
                      onChange={(event) => setNewStep(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault();
                          addStep();
                        }
                      }}
                      placeholder="Add a step"
                    />
                    {newStep.trim() && <button onClick={addStep}>Add</button>}
                  </div>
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
                  <p>Photos are resized and saved privately on this device.</p>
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
                      <div className="comment__avatar">{comment.author.charAt(0)}</div>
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
