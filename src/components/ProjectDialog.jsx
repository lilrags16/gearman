import { useEffect, useState } from 'react';
import { AlertTriangle, Trash2, X } from 'lucide-react';
import { makeId } from '../lib/utils';

const COLORS = ['#f28c28', '#42a5a1', '#d95d76', '#7a8ee8', '#8bb55a', '#d2a63f'];

export default function ProjectDialog({ project, onClose, onSave, onDelete }) {
  const editing = Boolean(project);
  const [draft, setDraft] = useState(() => ({
    // A save replaces the whole project. Preserve the crew revision, history
    // and any fields that this form does not edit.
    ...(project || {}),
    id: project?.id || makeId('project'),
    name: project?.name || '',
    vehicle: project?.vehicle || '',
    description: project?.description || '',
    color: project?.color || COLORS[0],
    createdAt: project?.createdAt || new Date().toISOString(),
    unassignedMaterials: project?.unassignedMaterials || [],
    tasks: project?.tasks || [],
  }));
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    const handleKey = (event) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  const update = (field, value) => setDraft((current) => ({ ...current, [field]: value }));

  return (
    <div className="modal-scrim" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="project-dialog" role="dialog" aria-modal="true" aria-labelledby="project-dialog-title">
        <header>
          <div>
            <span className="eyebrow">{editing ? 'Project settings' : 'New project'}</span>
            <h2 id="project-dialog-title">{editing ? 'Tune the project details' : 'What are you wrenching on?'}</h2>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={20} /></button>
        </header>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (draft.name.trim()) onSave({ ...draft, name: draft.name.trim() });
          }}
        >
          <label className="field">
            <span>Project name</span>
            <input
              autoFocus
              value={draft.name}
              onChange={(event) => update('name', event.target.value)}
              placeholder="e.g. 1972 Bronco Build"
              required
            />
          </label>
          <label className="field">
            <span>Machine or category</span>
            <input
              value={draft.vehicle}
              onChange={(event) => update('vehicle', event.target.value)}
              placeholder="e.g. 1972 Ford Bronco · 302 V8"
            />
          </label>
          <label className="field">
            <span>Goal</span>
            <textarea
              value={draft.description}
              onChange={(event) => update('description', event.target.value)}
              placeholder="What does done look like?"
              rows="3"
            />
          </label>
          <fieldset className="color-picker">
            <legend>Project color</legend>
            <div>
              {COLORS.map((color) => (
                <button
                  type="button"
                  key={color}
                  className={draft.color === color ? 'color-swatch color-swatch--active' : 'color-swatch'}
                  style={{ '--swatch': color }}
                  onClick={() => update('color', color)}
                  aria-label={`Use ${color}`}
                />
              ))}
            </div>
          </fieldset>

          {editing && onDelete && (
            <div className="danger-zone">
              {!confirmDelete ? (
                <button type="button" className="text-danger" onClick={() => setConfirmDelete(true)}>
                  <Trash2 size={16} /> {project.collaboration?.role === 'editor' ? 'Leave shared project' : project.collaboration ? 'Delete shared project' : 'Delete project'}
                </button>
              ) : (
                <div className="delete-confirm">
                  <AlertTriangle size={18} />
                  <span>{project.collaboration?.role === 'editor'
                    ? 'This removes the project from your shop. The owner keeps all project data.'
                    : project.collaboration
                      ? 'This removes the shared project, tasks, and photos for every crew member.'
                      : 'This removes every task and photo in this project.'}</span>
                  <button type="button" onClick={() => onDelete(project.id)}>{project.collaboration?.role === 'editor' ? 'Leave it' : 'Delete it'}</button>
                  <button type="button" onClick={() => setConfirmDelete(false)}>Cancel</button>
                </div>
              )}
            </div>
          )}

          <footer>
            <button type="button" className="btn btn--ghost" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn--primary" disabled={!draft.name.trim()}>
              {editing ? 'Save project' : 'Create project'}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}
