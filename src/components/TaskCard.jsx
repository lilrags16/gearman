import {
  Camera,
  Check,
  CheckCircle2,
  Circle,
  Clock3,
  LockKeyhole,
  MessageSquare,
  Package,
  UserRound,
} from 'lucide-react';
import {
  dueState,
  formatMoney,
  getBlockingTasks,
  isTaskBlocked,
} from '../lib/utils';

export default function TaskCard({ task, tasks, members, onOpen, onToggleDone }) {
  const blockedBy = getBlockingTasks(task, tasks);
  const blocked = isTaskBlocked(task, tasks);
  const subtasks = task.subtasks || [];
  const completedSubtasks = subtasks.filter((item) => item.done).length;
  const subtaskPercent = subtasks.length
    ? Math.round((completedSubtasks / subtasks.length) * 100)
    : 0;
  // The checklist order defines the next step even when a later step
  // has an earlier date. Completion of the parent is tracked separately.
  const nextSubtask = subtasks.find((item) => !item.done);
  const materialTotal = task.materials.reduce(
    (total, item) => total + Number(item.quantity || 0) * Number(item.cost || 0),
    0,
  );
  const due = task.status !== 'done' ? dueState(task.dueDate) : null;
  const assignee = (members || []).find((member) => member.id === task.assigneeId);

  return (
    <article
      className={`task-card task-card--${task.status} ${blocked ? 'task-card--blocked' : ''}`}
      onClick={() => onOpen(task.id)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen(task.id);
        }
      }}
      tabIndex="0"
      role="button"
      aria-label={`Open ${task.title}`}
    >
      {task.photos[0] && (
        <div className="task-card__photo">
          <img src={task.photos[0].dataUrl} alt="" />
          {task.photos.length > 1 && <span>+{task.photos.length - 1}</span>}
        </div>
      )}
      <div className="task-card__body">
        <div className="task-card__topline">
          <span className={`priority priority--${task.priority}`}>{task.priority}</span>
          {blocked && (
            <span className="blocked-pill">
              <LockKeyhole size={13} /> Blocked
            </span>
          )}
          {task.status === 'done' && (
            <span className="done-pill">
              <CheckCircle2 size={13} /> Finished
            </span>
          )}
          {due && (
            <span className={`due due--${due.tone}`}>
              <Clock3 size={13} /> {due.label}
            </span>
          )}
          {assignee && (
            <span className="assignee-pill" title={`Assigned to ${assignee.displayName}`}>
              <UserRound size={13} /> {assignee.displayName}
            </span>
          )}
        </div>

        <div className="task-card__title-row">
          <div>
            <h3>{task.title}</h3>
            {task.description && <p>{task.description}</p>}
          </div>
          <button
            className={`task-check ${task.status === 'done' ? 'task-check--done' : ''}`}
            onClick={(event) => {
              event.stopPropagation();
              onToggleDone(task.id);
            }}
            aria-label={task.status === 'done' ? `Reopen ${task.title}` : `Complete ${task.title}`}
            title={task.status === 'done' ? 'Mark not done' : 'Mark complete'}
          >
            {task.status === 'done' ? <Check size={18} /> : <Circle size={19} />}
          </button>
        </div>

        {blockedBy.length > 0 && (
          <div className="blocked-reason">
            Waiting on {blockedBy.map((dependency) => dependency.title).join(' and ')}
          </div>
        )}

        {subtasks.length > 0 && (
          <div className="task-card__subtasks">
            <div className="task-card__subtask-summary">
              <span><CheckCircle2 size={14} /> {completedSubtasks}/{subtasks.length} subtasks</span>
              <strong>{subtaskPercent}%</strong>
            </div>
            <div className="task-card__subtask-track" aria-hidden="true"><span style={{ width: `${subtaskPercent}%` }} /></div>
            <small>{nextSubtask ? <>Next: <strong>{nextSubtask.title}</strong></> : 'All subtasks complete'}</small>
          </div>
        )}

        {(task.materials.length > 0 || task.comments.length > 0 || task.photos.length > 0) && (
          <div className="task-card__meta">
            {task.materials.length > 0 && (
              <span>
                <Package size={15} />
                {task.materials.length} {task.materials.length === 1 ? 'part' : 'parts'} · {formatMoney(materialTotal)}
              </span>
            )}
            {task.comments.length > 0 && (
              <span>
                <MessageSquare size={15} /> {task.comments.length}
              </span>
            )}
            {task.photos.length > 0 && (
              <span>
                <Camera size={15} /> {task.photos.length}
              </span>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
