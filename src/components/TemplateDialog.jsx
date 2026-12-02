import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardPlus,
  Package,
  Search,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { BUILT_IN_TEMPLATES } from '../lib/templates';

export default function TemplateDialog({ templates, onClose, onUse, onDelete }) {
  const [search, setSearch] = useState('');
  const allTemplates = useMemo(
    () => [...BUILT_IN_TEMPLATES, ...(templates || [])],
    [templates],
  );
  const visible = allTemplates.filter((template) => {
    const query = search.trim().toLowerCase();
    return !query || [template.name, template.description]
      .some((value) => value?.toLowerCase().includes(query));
  });

  useEffect(() => {
    const handleKey = (event) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', handleKey);
    document.body.classList.add('drawer-open');
    return () => {
      window.removeEventListener('keydown', handleKey);
      document.body.classList.remove('drawer-open');
    };
  }, [onClose]);

  return (
    <div className="modal-scrim" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="template-dialog" role="dialog" aria-modal="true" aria-labelledby="template-title">
        <header>
          <div>
            <span className="eyebrow">Repeatable work</span>
            <h2 id="template-title">Start from a shop template</h2>
            <p>Drop a proven checklist and parts starter into this project, then tune it for the job.</p>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close templates"><X size={20} /></button>
        </header>

        <label className="search-box template-search">
          <Search size={17} />
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search templates" autoFocus />
          {search && <button onClick={() => setSearch('')} aria-label="Clear search"><X size={15} /></button>}
        </label>

        <div className="template-grid">
          {visible.map((template) => (
            <article className="template-card" key={template.id}>
              <div className="template-card__top">
                <span className={template.builtIn ? 'template-card__icon' : 'template-card__icon template-card__icon--custom'}>
                  {template.builtIn ? <Wrench size={19} /> : <ClipboardPlus size={19} />}
                </span>
                <span className="template-card__type">{template.builtIn ? 'Gearman template' : 'Your template'}</span>
                {!template.builtIn && (
                  <button className="template-card__delete" onClick={() => onDelete(template.id)} aria-label={`Delete ${template.name}`} title="Delete template">
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
              <h3>{template.name}</h3>
              <p>{template.description || 'A reusable work order ready for your next project.'}</p>
              <div className="template-card__stats">
                <span><CheckCircle2 size={14} /> {(template.subtasks || []).length} steps</span>
                <span><Package size={14} /> {(template.materials || []).length} parts</span>
              </div>
              <button className="btn btn--primary" onClick={() => onUse(template)}>
                <ClipboardPlus size={17} /> Add to project
              </button>
            </article>
          ))}
        </div>

        {!visible.length && (
          <div className="template-empty">
            <Search size={24} />
            <strong>No templates match that search</strong>
            <span>Try a broader job name.</span>
          </div>
        )}
      </section>
    </div>
  );
}
