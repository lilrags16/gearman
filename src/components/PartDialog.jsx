import { useEffect, useState } from 'react';
import {
  ChevronDown,
  ExternalLink,
  Package,
  Trash2,
  X,
} from 'lucide-react';
import { makeId, normalizePart } from '../lib/utils';

export default function PartDialog({ project, entry, onClose, onSave, onDelete }) {
  const editing = Boolean(entry?.part);
  const [draft, setDraft] = useState(() =>
    normalizePart(entry?.part || { id: makeId('material') }),
  );
  // Assignment comes from the list containing the part. App moves the
  // record between lists on save, so the part itself has no taskId field.
  const [taskId, setTaskId] = useState(entry?.taskId || '');
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    const handleKey = (event) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  const update = (field, value) => {
    setDraft((current) => ({
      ...current,
      [field]: value,
      ...(field === 'procurement' ? { purchased: value === 'received' } : {}),
    }));
  };

  return (
    <div
      className="modal-scrim"
      role="presentation"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section className="project-dialog part-dialog" role="dialog" aria-modal="true" aria-labelledby="part-dialog-title">
        <header>
          <div className="part-dialog__heading">
            <span className="part-dialog__mark"><Package size={20} /></span>
            <div>
              <span className="eyebrow">{editing ? 'Part details' : 'Add to parts list'}</span>
              <h2 id="part-dialog-title">{editing ? draft.name || 'Edit part' : 'Track a new part'}</h2>
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={20} /></button>
        </header>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!draft.name.trim()) return;
            onSave({
              part: {
                ...draft,
                name: draft.name.trim(),
                partNumber: draft.partNumber.trim(),
                supplier: draft.supplier.trim(),
                sourceUrl: draft.sourceUrl.trim(),
                details: draft.details.trim(),
              },
              taskId,
              originalTaskId: entry?.taskId || '',
            });
          }}
        >
          <div className="part-dialog__status-row">
            <label className="field">
              <span>Assigned work order</span>
              <div className="select-wrap">
                <select value={taskId} onChange={(event) => setTaskId(event.target.value)}>
                  <option value="">General project / not assigned</option>
                  {project.tasks.map((task) => (
                    <option key={task.id} value={task.id}>{task.title}</option>
                  ))}
                </select>
                <ChevronDown size={15} />
              </div>
            </label>
            <label className="field">
              <span>Procurement status</span>
              <div className={`select-wrap procurement-field procurement-field--${draft.procurement}`}>
                <select value={draft.procurement} onChange={(event) => update('procurement', event.target.value)}>
                  <option value="needed">Need to buy</option>
                  <option value="ordered">Ordered</option>
                  <option value="received">On hand</option>
                </select>
                <ChevronDown size={15} />
              </div>
            </label>
          </div>

          <label className="field field--prominent">
            <span>Part or material</span>
            <input
              autoFocus
              value={draft.name}
              onChange={(event) => update('name', event.target.value)}
              placeholder="e.g. Front brake hose"
              required
            />
          </label>

          <div className="field-row">
            <label className="field">
              <span>Part number / SKU</span>
              <input value={draft.partNumber} onChange={(event) => update('partNumber', event.target.value)} placeholder="Optional" />
            </label>
            <label className="field">
              <span>Supplier</span>
              <input value={draft.supplier} onChange={(event) => update('supplier', event.target.value)} placeholder="Store or vendor" />
            </label>
          </div>

          <div className="field-row part-dialog__numbers">
            <label className="field">
              <span>Quantity</span>
              <input type="number" min="0" step="0.1" value={draft.quantity} onChange={(event) => update('quantity', event.target.value)} />
            </label>
            <label className="field">
              <span>Unit</span>
              <input value={draft.unit} onChange={(event) => update('unit', event.target.value)} placeholder="ea" />
            </label>
            <label className="field">
              <span>Unit cost</span>
              <div className="money-input">
                <span>$</span>
                <input type="number" min="0" step="0.01" value={draft.cost} onChange={(event) => update('cost', event.target.value)} placeholder="0.00" />
              </div>
            </label>
          </div>

          <label className="field">
            <span>Purchase link</span>
            <div className="part-link-field">
              <input type="url" value={draft.sourceUrl} onChange={(event) => update('sourceUrl', event.target.value)} placeholder="https://…" />
              {draft.sourceUrl && (
                <a href={draft.sourceUrl} target="_blank" rel="noreferrer" aria-label="Open purchase link">
                  <ExternalLink size={16} />
                </a>
              )}
            </div>
          </label>

          <label className="field">
            <span>Fitment and details</span>
            <textarea
              value={draft.details}
              onChange={(event) => update('details', event.target.value)}
              placeholder="Measurements, finish, fitment, alternates, or anything to verify before ordering…"
              rows="3"
            />
          </label>

          {editing && (
            <div className="danger-zone part-dialog__danger">
              {!confirmDelete ? (
                <button type="button" className="text-danger" onClick={() => setConfirmDelete(true)}>
                  <Trash2 size={16} /> Remove part
                </button>
              ) : (
                <div className="delete-confirm">
                  <Trash2 size={17} />
                  <span>Remove this part from the project?</span>
                  <button type="button" onClick={() => onDelete(draft.id)}>Remove</button>
                  <button type="button" onClick={() => setConfirmDelete(false)}>Cancel</button>
                </div>
              )}
            </div>
          )}

          <footer>
            <button type="button" className="btn btn--ghost" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn--primary" disabled={!draft.name.trim()}>
              {editing ? 'Save part' : 'Add to list'}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}
