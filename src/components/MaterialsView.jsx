import { Check, Package, ShoppingCart } from 'lucide-react';
import { formatMoney, projectMetrics } from '../lib/utils';

export default function MaterialsView({ project, onTogglePurchased, onOpenTask }) {
  const items = project.tasks.flatMap((task) =>
    task.materials.map((material) => ({ ...material, taskId: task.id, taskTitle: task.title })),
  );
  const metrics = projectMetrics(project);
  const purchased = items.filter((item) => item.purchased).length;

  if (!items.length) {
    return (
      <div className="empty-state">
        <span className="empty-state__icon"><Package size={28} /></span>
        <h3>No parts on the bench yet</h3>
        <p>Add materials to a task and they will roll up into this shopping list.</p>
      </div>
    );
  }

  return (
    <div className="materials-panel">
      <div className="materials-panel__summary">
        <div>
          <span className="eyebrow">Project parts</span>
          <strong>{purchased} of {items.length} on hand</strong>
        </div>
        <div className="materials-panel__money">
          <span>Purchased {formatMoney(metrics.purchasedTotal)}</span>
          <strong>{formatMoney(metrics.materialTotal)} planned</strong>
        </div>
      </div>

      <div className="shopping-list">
        <div className="shopping-list__head">
          <span>Part / material</span>
          <span>Qty</span>
          <span>Cost</span>
          <span>Status</span>
        </div>
        {items.map((item) => (
          <div className={`shopping-row ${item.purchased ? 'shopping-row--done' : ''}`} key={item.id}>
            <button
              className="shopping-row__name"
              onClick={() => onOpenTask(item.taskId)}
              title={`Open ${item.taskTitle}`}
            >
              <span className="shopping-row__box"><Package size={16} /></span>
              <span>
                <strong>{item.name}</strong>
                <small>{item.taskTitle}</small>
              </span>
            </button>
            <span className="shopping-row__qty">{item.quantity || 0} {item.unit}</span>
            <span>{formatMoney(Number(item.quantity || 0) * Number(item.cost || 0))}</span>
            <button
              className={`purchase-toggle ${item.purchased ? 'purchase-toggle--done' : ''}`}
              onClick={() => onTogglePurchased(item.taskId, item.id)}
            >
              {item.purchased ? <Check size={15} /> : <ShoppingCart size={15} />}
              {item.purchased ? 'On hand' : 'Need to buy'}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
