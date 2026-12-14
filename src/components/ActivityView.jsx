import {
  CheckCircle2,
  ClipboardList,
  History,
  Package,
  Settings2,
  UserRound,
  Users,
} from 'lucide-react';
import { relativeTime } from '../lib/utils';

const ICONS = {
  task: ClipboardList,
  completion: CheckCircle2,
  part: Package,
  crew: Users,
  project: Settings2,
  template: ClipboardList,
};

function dayLabel(value) {
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return 'Earlier';
  const today = new Date();
  const startToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const startDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  // Local midnights can be 23 or 25 hours apart across daylight saving changes.
  const difference = Math.round((startToday - startDate) / 86400000);
  if (difference === 0) return 'Today';
  if (difference === 1) return 'Yesterday';
  return new Intl.DateTimeFormat(undefined, { month: 'long', day: 'numeric', year: 'numeric' }).format(date);
}

export default function ActivityView({ project, onOpenTask }) {
  const activity = [...(project.activity || [])]
    .sort((left, right) => String(right.createdAt).localeCompare(String(left.createdAt)));
  const groups = activity.reduce((result, event) => {
    const label = dayLabel(event.createdAt);
    const existing = result.find((group) => group.label === label);
    if (existing) existing.events.push(event);
    else result.push({ label, events: [event] });
    return result;
  }, []);

  return (
    <div className="activity-workspace">
      <div className="activity-heading">
        <div>
          <span className="eyebrow">Build record</span>
          <h2>Project history</h2>
          <p>A running log of work, parts, assignments, and project changes.</p>
        </div>
        <div className="activity-heading__count"><History size={18} /> {activity.length} updates</div>
      </div>

      {groups.length ? (
        <div className="activity-timeline">
          {groups.map((group) => (
            <section className="activity-day" key={group.label}>
              <h3>{group.label}</h3>
              <div>
                {group.events.map((event) => {
                  const Icon = ICONS[event.type] || History;
                  const content = (
                    <>
                      <span className={`activity-event__icon activity-event__icon--${event.type || 'project'}`}><Icon size={17} /></span>
                      <span className="activity-event__avatar">{event.actorName?.charAt(0).toUpperCase() || <UserRound size={14} />}</span>
                      <span className="activity-event__copy">
                        <strong>{event.actorName || 'Gearman'}</strong>
                        <span>{event.summary}</span>
                      </span>
                      <time dateTime={event.createdAt}>{relativeTime(event.createdAt)}</time>
                    </>
                  );
                  return event.taskId ? (
                    <button className="activity-event" key={event.id} onClick={() => onOpenTask(event.taskId)}>
                      {content}
                    </button>
                  ) : (
                    <article className="activity-event" key={event.id}>{content}</article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="activity-empty">
          <span><History size={27} /></span>
          <h3>The build log starts with your next change</h3>
          <p>Task updates, completed work, parts movement, and crew assignments will appear here.</p>
        </div>
      )}
    </div>
  );
}
