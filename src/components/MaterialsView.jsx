import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Package,
  PackageCheck,
  Pencil,
  Plus,
  Search,
  ShoppingCart,
  Truck,
  X,
} from 'lucide-react';
import {
  formatMoney,
  PROCUREMENT_LABELS,
  projectMetrics,
  projectParts,
} from '../lib/utils';

const PART_FILTERS = [
  { id: 'needed', label: 'Need to buy', icon: ShoppingCart },
  { id: 'ordered', label: 'Ordered', icon: Truck },
  { id: 'received', label: 'On hand', icon: PackageCheck },
  { id: 'all', label: 'All parts', icon: Package },
];

export default function MaterialsView({
  project,
  onStatusChange,
  onOpenTask,
  onEditPart,
  onAddPart,
}) {
  const [filter, setFilter] = useState('needed');
  const [search, setSearch] = useState('');
  const entries = useMemo(() => projectParts(project), [project]);
  const metrics = projectMetrics(project);

  useEffect(() => {
    setFilter('needed');
    setSearch('');
  }, [project.id]);

  const counts = {
    needed: metrics.neededCount,
    ordered: metrics.orderedCount,
    received: metrics.receivedCount,
    all: metrics.partCount,
  };

  // Filters narrow the rows only. Keep the counts and costs above the
  // shopping list based on the entire project.
  const filtered = entries.filter((entry) => {
    if (filter !== 'all' && entry.part.procurement !== filter) return false;
    const query = search.trim().toLowerCase();
    if (!query) return true;
    return [
      entry.part.name,
      entry.part.partNumber,
      entry.part.supplier,
      entry.part.details,
      entry.taskTitle,
    ].some((value) => value?.toLowerCase().includes(query));
  });

  if (!entries.length) {
    return (
      <div className="empty-state parts-empty">
        <span className="empty-state__icon"><Package size={28} /></span>
        <h3>No parts on the list yet</h3>
        <p>Add a part, assign it to a work order, and Gearman will keep the shopping list and costs together.</p>
        <button className="btn btn--primary" onClick={onAddPart}><Plus size={17} /> Add first part</button>
      </div>
    );
  }

  return (
    <div className="parts-workspace">
      <div className="parts-workspace__heading">
        <div>
          <span className="eyebrow">Procurement board</span>
          <h2>Parts run</h2>
          <p>See what to buy next, what is on the way, and what is already on the shelf.</p>
        </div>
        <button className="btn btn--primary" onClick={onAddPart}><Plus size={17} /> Add part</button>
      </div>

      <div className="parts-overview">
        <button className={filter === 'needed' ? 'part-stat part-stat--active' : 'part-stat'} onClick={() => setFilter('needed')}>
          <span className="part-stat__icon part-stat__icon--needed"><ShoppingCart size={18} /></span>
          <span><small>Still to get</small><strong>{metrics.neededCount}</strong></span>
          <em>{formatMoney(metrics.neededTotal)}</em>
        </button>
        <button className={filter === 'ordered' ? 'part-stat part-stat--active' : 'part-stat'} onClick={() => setFilter('ordered')}>
          <span className="part-stat__icon part-stat__icon--ordered"><Truck size={18} /></span>
          <span><small>On the way</small><strong>{metrics.orderedCount}</strong></span>
          <em>{formatMoney(metrics.orderedTotal)}</em>
        </button>
        <button className={filter === 'received' ? 'part-stat part-stat--active' : 'part-stat'} onClick={() => setFilter('received')}>
          <span className="part-stat__icon part-stat__icon--received"><PackageCheck size={18} /></span>
          <span><small>On hand</small><strong>{metrics.receivedCount}</strong></span>
          <em>{formatMoney(metrics.purchasedTotal)}</em>
        </button>
        <button className={filter === 'all' ? 'part-stat part-stat--active' : 'part-stat'} onClick={() => setFilter('all')}>
          <span className="part-stat__icon"><Package size={18} /></span>
          <span><small>Total planned</small><strong>{metrics.partCount}</strong></span>
          <em>{formatMoney(metrics.materialTotal)}</em>
        </button>
      </div>

      <div className="materials-panel parts-panel">
        <div className="parts-toolbar">
          <div className="parts-filters" aria-label="Part status filter">
            {PART_FILTERS.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                className={filter === id ? 'parts-filter parts-filter--active' : 'parts-filter'}
                onClick={() => setFilter(id)}
              >
                <Icon size={15} /> {label}<span>{counts[id]}</span>
              </button>
            ))}
          </div>
          <label className="search-box parts-search">
            <Search size={17} />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search part, SKU, or supplier" />
            {search && <button onClick={() => setSearch('')} aria-label="Clear part search"><X size={15} /></button>}
          </label>
        </div>

        {filtered.length ? (
          <div className="shopping-list">
            <div className="shopping-list__head">
              <span>Part / assignment</span>
              <span>Supplier / details</span>
              <span>Qty</span>
              <span>Extended cost</span>
              <span>Procurement</span>
              <span aria-label="Actions" />
            </div>
            {filtered.map((entry) => {
              const { part } = entry;
              const extended = Number(part.quantity || 0) * Number(part.cost || 0);
              return (
                <div className={`shopping-row shopping-row--${part.procurement}`} key={part.id}>
                  <button className="shopping-row__name" onClick={() => onEditPart(entry)} title={`Edit ${part.name}`}>
                    <span className={`shopping-row__box shopping-row__box--${part.procurement}`}>
                      {part.procurement === 'received' ? <CheckCircle2 size={16} /> : part.procurement === 'ordered' ? <Truck size={16} /> : <Package size={16} />}
                    </span>
                    <span>
                      <strong>{part.name || 'Untitled part'}</strong>
                      <small>{part.partNumber ? `#${part.partNumber} · ` : ''}{entry.taskTitle}</small>
                    </span>
                  </button>
                  <div className="shopping-row__details">
                    <strong>{part.supplier || 'Supplier not set'}</strong>
                    <small>{part.details || 'No fitment notes yet'}</small>
                  </div>
                  <span className="shopping-row__qty">{part.quantity || 0} {part.unit}</span>
                  <span className="shopping-row__cost">{formatMoney(extended)}</span>
                  <div className={`row-status row-status--${part.procurement}`}>
                    <select
                      value={part.procurement}
                      onChange={(event) => onStatusChange(entry.taskId, part.id, event.target.value)}
                      aria-label={`Procurement status for ${part.name}`}
                    >
                      <option value="needed">Need to buy</option>
                      <option value="ordered">Ordered</option>
                      <option value="received">On hand</option>
                    </select>
                    <ChevronDown size={14} />
                  </div>
                  <div className="shopping-row__actions">
                    {part.sourceUrl && (
                      <a href={part.sourceUrl} target="_blank" rel="noreferrer" aria-label={`Open purchase link for ${part.name}`} title="Open purchase link">
                        <ExternalLink size={16} />
                      </a>
                    )}
                    {entry.taskId && (
                      <button onClick={() => onOpenTask(entry.taskId)} aria-label={`Open ${entry.taskTitle}`} title="Open assigned task">
                        <CheckCircle2 size={16} />
                      </button>
                    )}
                    <button onClick={() => onEditPart(entry)} aria-label={`Edit ${part.name}`} title="Edit part">
                      <Pencil size={16} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="parts-no-results">
            <span><PackageCheck size={24} /></span>
            <strong>{search ? 'No parts match that search' : `No parts marked “${PROCUREMENT_LABELS[filter]}”`}</strong>
            <p>{search ? 'Try a part number, supplier, task, or different phrase.' : 'Choose another status or add a new part.'}</p>
          </div>
        )}
      </div>
    </div>
  );
}
