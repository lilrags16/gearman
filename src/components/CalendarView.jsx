import { useMemo, useState } from 'react';
import { CalendarDays, CheckCircle2, Clock3, ListTodo } from 'lucide-react';
import { formatDate } from '../lib/utils';

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Due dates are local calendar days. Converting to UTC here could move
// a deadline into another grid cell near midnight.
function dateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function monthCells(anchor) {
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const start = new Date(first);
  start.setDate(1 - first.getDay());
  // Six full weeks cover every month, including leading and trailing days.
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    return date;
  });
}

function calendarEntries(project) {
  return (project.tasks || []).flatMap((task) => {
    const entries = [];
    if (task.dueDate) {
      entries.push({
        id: task.id,
        taskId: task.id,
        date: task.dueDate,
        title: task.title,
        status: task.status,
        kind: 'task',
      });
    }
    // A step can have its own deadline even if its parent has none.
    // Keep the parent ID so selecting either entry opens the same editor.
    for (const step of task.subtasks || []) {
      if (!step.dueDate) continue;
      entries.push({
        id: `${task.id}:${step.id}`,
        taskId: task.id,
        date: step.dueDate,
        title: step.title,
        parentTitle: task.title,
        status: step.done ? 'done' : task.status,
        kind: 'subtask',
      });
    }
    return entries;
  });
}

export default function CalendarView({ project, onOpenTask }) {
  const [anchor, setAnchor] = useState(() => {
    const nextDue = calendarEntries(project)
      .filter((entry) => entry.status !== 'done' && entry.date >= dateKey(new Date()))
      .sort((left, right) => left.date.localeCompare(right.date))[0];
    const parsed = nextDue ? new Date(`${nextDue.date}T12:00:00`) : new Date();
    return new Date(parsed.getFullYear(), parsed.getMonth(), 1);
  });
  const entries = useMemo(() => calendarEntries(project), [project]);
  const entriesByDate = useMemo(() => {
    const grouped = new Map();
    for (const entry of entries) {
      grouped.set(entry.date, [...(grouped.get(entry.date) || []), entry]);
    }
    return grouped;
  }, [entries]);
  const cells = monthCells(anchor);
  const today = dateKey(new Date());
  const unscheduled = (project.tasks || []).filter((task) => !task.dueDate && task.status !== 'done');
  const dueThisMonth = entries.filter((entry) => {
    const date = new Date(`${entry.date}T12:00:00`);
    return date.getFullYear() === anchor.getFullYear() && date.getMonth() === anchor.getMonth();
  }).length;
  const monthEntries = entries
    .filter((entry) => {
      const date = new Date(`${entry.date}T12:00:00`);
      return date.getFullYear() === anchor.getFullYear() && date.getMonth() === anchor.getMonth();
    })
    .sort((left, right) => left.date.localeCompare(right.date));

  const shiftMonth = (amount) => {
    setAnchor((current) => new Date(current.getFullYear(), current.getMonth() + amount, 1));
  };

  return (
    <div className="calendar-workspace">
      <div className="calendar-heading">
        <div>
          <span className="eyebrow">Schedule board</span>
          <h2>Shop calendar</h2>
          <p>Task deadlines and subtask target dates in one place.</p>
        </div>
        <div className="calendar-heading__stat">
          <CalendarDays size={19} />
          <span><strong>{dueThisMonth}</strong> dates this month</span>
        </div>
      </div>

      <div className="calendar-layout">
        <section className="calendar-panel" aria-label="Project calendar">
          <header className="calendar-nav">
            <button onClick={() => shiftMonth(-1)}>Previous</button>
            <h3>{new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(anchor)}</h3>
            <div>
              <button onClick={() => setAnchor(new Date(new Date().getFullYear(), new Date().getMonth(), 1))}>Today</button>
              <button onClick={() => shiftMonth(1)}>Next</button>
            </div>
          </header>
          <div className="calendar-weekdays" aria-hidden="true">
            {DAY_LABELS.map((label) => <span key={label}>{label}</span>)}
          </div>
          <div className="calendar-grid">
            {cells.map((date) => {
              const key = dateKey(date);
              const dayEntries = entriesByDate.get(key) || [];
              const outside = date.getMonth() !== anchor.getMonth();
              return (
                <div className={`calendar-day ${outside ? 'calendar-day--outside' : ''} ${key === today ? 'calendar-day--today' : ''}`} key={key}>
                  <div className="calendar-day__number">
                    <span>{date.getDate()}</span>
                    {key === today && <small>Today</small>}
                  </div>
                  <div className="calendar-day__events">
                    {dayEntries.slice(0, 3).map((entry) => (
                      <button
                        key={entry.id}
                        className={`calendar-event calendar-event--${entry.status} ${entry.kind === 'subtask' ? 'calendar-event--subtask' : ''}`}
                        onClick={() => onOpenTask(entry.taskId)}
                        title={entry.parentTitle ? `${entry.parentTitle}: ${entry.title}` : entry.title}
                      >
                        {entry.status === 'done' ? <CheckCircle2 size={12} /> : <Clock3 size={12} />}
                        <span>{entry.title}</span>
                      </button>
                    ))}
                    {dayEntries.length > 3 && <small className="calendar-day__more">+{dayEntries.length - 3} more</small>}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="calendar-mobile-agenda">
            {monthEntries.map((entry) => (
              <button key={entry.id} onClick={() => onOpenTask(entry.taskId)}>
                <time dateTime={entry.date}>
                  <strong>{new Date(`${entry.date}T12:00:00`).getDate()}</strong>
                  <span>{new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(new Date(`${entry.date}T12:00:00`))}</span>
                </time>
                <span className="calendar-mobile-agenda__copy">
                  <strong>{entry.title}</strong>
                  <small>{entry.parentTitle || (entry.kind === 'subtask' ? 'Subtask' : 'Work order')}</small>
                </span>
                <span className={`calendar-mobile-agenda__status calendar-mobile-agenda__status--${entry.status}`}>
                  {entry.status === 'done' ? 'Done' : entry.status === 'in-progress' ? 'In progress' : 'To do'}
                </span>
              </button>
            ))}
            {!monthEntries.length && (
              <div className="calendar-mobile-agenda__empty">
                <CalendarDays size={22} />
                <strong>No dates this month</strong>
                <span>Use Next to look ahead or set a task deadline.</span>
              </div>
            )}
          </div>
        </section>

        <aside className="calendar-backlog">
          <div className="calendar-backlog__title">
            <span><ListTodo size={18} /></span>
            <div><h3>Needs a date</h3><p>Open work without a deadline.</p></div>
          </div>
          <div className="calendar-backlog__list">
            {unscheduled.map((task) => (
              <button key={task.id} onClick={() => onOpenTask(task.id)}>
                <span className={`priority priority--${task.priority}`}>{task.priority}</span>
                <strong>{task.title}</strong>
                <small>{task.status === 'in-progress' ? 'In progress' : 'To do'}</small>
              </button>
            ))}
            {!unscheduled.length && (
              <div className="calendar-backlog__empty">
                <CheckCircle2 size={21} />
                <strong>Everything is scheduled</strong>
              </div>
            )}
          </div>
          {entries.length > 0 && (
            <p className="calendar-backlog__foot">Next date: {formatDate([...entries].sort((a, b) => a.date.localeCompare(b.date))[0].date, { year: 'numeric' })}</p>
          )}
        </aside>
      </div>
    </div>
  );
}
