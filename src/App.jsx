import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock3,
  CloudOff,
  Gauge,
  LockKeyhole,
  Package,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Wrench,
  X,
} from 'lucide-react';
import Sidebar from './components/Sidebar';
import TaskCard from './components/TaskCard';
import TaskDrawer from './components/TaskDrawer';
import MaterialsView from './components/MaterialsView';
import PartDialog from './components/PartDialog';
import ProjectDialog from './components/ProjectDialog';
import { seedWorkspace } from './lib/seed';
import { loadWorkspace, saveWorkspace } from './lib/storage';
import { getServerWorkspace, saveServerWorkspace } from './lib/api';
import {
  formatMoney,
  isTaskBlocked,
  normalizePart,
  projectMetrics,
} from './lib/utils';

const FILTERS = [
  { id: 'all', label: 'All work' },
  { id: 'ready', label: 'Ready' },
  { id: 'blocked', label: 'Blocked' },
  { id: 'done', label: 'Done' },
];

const PRIORITY_ORDER = { high: 0, medium: 1, low: 2 };
const STATUS_ORDER = { 'in-progress': 0, todo: 1, done: 3 };

function copy(value) {
  return structuredClone(value);
}

export default function App({ session, onSessionExpired, onOpenAccount }) {
  const [workspace, setWorkspace] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [saveStatus, setSaveStatus] = useState('saved');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [openTaskId, setOpenTaskId] = useState(null);
  const [taskIsNew, setTaskIsNew] = useState(false);
  const [projectDialog, setProjectDialog] = useState(null);
  const [partDialog, setPartDialog] = useState(null);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [view, setView] = useState('tasks');
  const [toast, setToast] = useState(null);
  const hydrated = useRef(false);
  const saveChain = useRef(Promise.resolve());
  const saveSequence = useRef(0);

  useEffect(() => {
    let active = true;
    hydrated.current = false;
    setLoadError('');
    getServerWorkspace()
      .then(async (remote) => {
        const local = await loadWorkspace(session.user.id).catch(() => null);
        const nextWorkspace = remote.workspace?.projects
          ? remote.workspace
          : local?.projects ? local : copy(seedWorkspace);
        if (!active) return;
        setWorkspace(nextWorkspace);
        hydrated.current = true;
        saveWorkspace(nextWorkspace, session.user.id).catch(() => {});
      })
      .catch((error) => {
        if (!active) return;
        if (error.status === 401) {
          onSessionExpired();
          return;
        }
        setLoadError(error.message || 'Your projects could not be loaded from the server.');
      });
    return () => {
      active = false;
    };
  }, [loadAttempt, onSessionExpired, session.user.id]);

  useEffect(() => {
    if (!workspace || !hydrated.current) return undefined;
    const sequence = ++saveSequence.current;
    const snapshot = copy(workspace);
    setSaveStatus('saving');
    const timer = window.setTimeout(() => {
      saveWorkspace(snapshot, session.user.id).catch(() => {});
      saveChain.current = saveChain.current
        .catch(() => {})
        .then(() => saveServerWorkspace(session.csrfToken, snapshot))
        .then(() => {
          if (sequence === saveSequence.current) setSaveStatus('saved');
        })
        .catch((error) => {
          if (error.status === 401) onSessionExpired();
          else if (sequence === saveSequence.current) setSaveStatus('error');
        });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [workspace, session.csrfToken, session.user.id, onSessionExpired]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(null), 3400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const activeProject = workspace?.projects.find(
    (project) => project.id === workspace.activeProjectId,
  ) || workspace?.projects[0];
  const metrics = useMemo(
    () => (activeProject ? projectMetrics(activeProject) : null),
    [activeProject],
  );

  const visibleTasks = useMemo(() => {
    if (!activeProject) return [];
    const query = search.trim().toLowerCase();
    return activeProject.tasks
      .filter((task) => {
        const blocked = isTaskBlocked(task, activeProject.tasks);
        if (filter === 'ready' && (task.status === 'done' || blocked)) return false;
        if (filter === 'blocked' && !blocked) return false;
        if (filter === 'done' && task.status !== 'done') return false;
        if (!query) return true;
        return [
          task.title,
          task.description,
          ...(task.materials || []).flatMap((item) => [item.name, item.partNumber, item.supplier, item.details]),
          ...(task.comments || []).map((comment) => comment.text),
        ].some((value) => value?.toLowerCase().includes(query));
      })
      .sort((a, b) => {
        const blockedDifference = Number(isTaskBlocked(a, activeProject.tasks)) - Number(isTaskBlocked(b, activeProject.tasks));
        if (blockedDifference) return blockedDifference;
        const statusDifference = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
        if (statusDifference) return statusDifference;
        return PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority];
      });
  }, [activeProject, filter, search]);

  if (!workspace && loadError) {
    return (
      <div className="auth-unavailable">
        <span><CloudOff size={28} /></span>
        <p className="eyebrow">SQLite connection</p>
        <h1>Your projects stayed put</h1>
        <p>{loadError}</p>
        <button className="btn btn--primary" onClick={() => setLoadAttempt((value) => value + 1)}>
          <RefreshCw size={17} /> Try again
        </button>
      </div>
    );
  }

  if (!workspace) {
    return (
      <div className="boot-screen">
        <span className="boot-screen__mark"><Wrench size={28} /></span>
        <strong>Opening the shop…</strong>
      </div>
    );
  }

  const updateProject = (projectId, updater) => {
    setWorkspace((current) => ({
      ...current,
      projects: current.projects.map((project) =>
        project.id === projectId
          ? typeof updater === 'function' ? updater(project) : updater
          : project,
      ),
    }));
  };

  const updateActiveProject = (updater) => {
    if (!activeProject) return;
    updateProject(activeProject.id, updater);
  };

  const selectProject = (projectId) => {
    setWorkspace((current) => ({ ...current, activeProjectId: projectId }));
    setOpenTaskId(null);
    setPartDialog(null);
    setFilter('all');
    setSearch('');
    setView('tasks');
  };

  const openNewTask = () => {
    setTaskIsNew(true);
    setOpenTaskId('__new__');
  };

  const openExistingTask = (taskId) => {
    setTaskIsNew(false);
    setOpenTaskId(taskId);
  };

  const closeTask = () => {
    setOpenTaskId(null);
    setTaskIsNew(false);
  };

  const saveTask = (task) => {
    const normalizedTask = {
      ...task,
      materials: (task.materials || []).map(normalizePart),
    };
    updateActiveProject((project) => ({
      ...project,
      tasks: taskIsNew
        ? [...project.tasks, normalizedTask]
        : project.tasks.map((current) => (current.id === normalizedTask.id ? normalizedTask : current)),
    }));
    closeTask();
    setToast({ tone: 'success', message: taskIsNew ? 'Task added to the board.' : 'Work order saved.' });
  };

  const deleteTask = (taskId) => {
    updateActiveProject((project) => {
      const removedTask = project.tasks.find((task) => task.id === taskId);
      return {
        ...project,
        unassignedMaterials: [
          ...(project.unassignedMaterials || []),
          ...(removedTask?.materials || []).map(normalizePart),
        ],
        tasks: project.tasks
          .filter((task) => task.id !== taskId)
          .map((task) => ({
            ...task,
            blockedBy: task.blockedBy.filter((dependencyId) => dependencyId !== taskId),
          })),
      };
    });
    closeTask();
    setToast({ tone: 'neutral', message: 'Task removed. Its parts remain in the general project list.' });
  };

  const toggleTaskDone = (taskId) => {
    let newlyReady = [];
    updateActiveProject((project) => {
      const beforeBlocked = new Set(
        project.tasks.filter((task) => isTaskBlocked(task, project.tasks)).map((task) => task.id),
      );
      const tasks = project.tasks.map((task) =>
        task.id === taskId
          ? {
              ...task,
              status: task.status === 'done' ? 'todo' : 'done',
              updatedAt: new Date().toISOString(),
            }
          : task,
      );
      newlyReady = tasks.filter(
        (task) => beforeBlocked.has(task.id) && !isTaskBlocked(task, tasks) && task.status !== 'done',
      );
      return { ...project, tasks };
    });
    window.setTimeout(() => {
      if (newlyReady.length) {
        setToast({
          tone: 'success',
          message: `${newlyReady.map((task) => task.title).join(', ')} ${newlyReady.length === 1 ? 'is' : 'are'} now ready.`,
        });
      }
    });
  };

  const updatePartStatus = (taskId, materialId, procurement) => {
    updateActiveProject((project) => ({
      ...project,
      unassignedMaterials: (project.unassignedMaterials || []).map((material) =>
        !taskId && material.id === materialId
          ? { ...normalizePart(material), procurement, purchased: procurement === 'received' }
          : material,
      ),
      tasks: project.tasks.map((task) =>
        task.id === taskId
          ? {
              ...task,
              materials: task.materials.map((material) =>
                material.id === materialId
                  ? { ...normalizePart(material), procurement, purchased: procurement === 'received' }
                  : material,
              ),
              updatedAt: new Date().toISOString(),
            }
          : task,
      ),
    }));
  };

  const savePart = ({ part, taskId }) => {
    const normalized = normalizePart(part);
    updateActiveProject((project) => {
      let tasks = project.tasks.map((task) => ({
        ...task,
        materials: (task.materials || []).filter((material) => material.id !== normalized.id),
      }));
      let unassignedMaterials = (project.unassignedMaterials || [])
        .filter((material) => material.id !== normalized.id);
      const targetExists = taskId && tasks.some((task) => task.id === taskId);
      if (targetExists) {
        tasks = tasks.map((task) =>
          task.id === taskId
            ? {
                ...task,
                materials: [...task.materials, normalized],
                updatedAt: new Date().toISOString(),
              }
            : task,
        );
      } else {
        unassignedMaterials = [...unassignedMaterials, normalized];
      }
      return { ...project, tasks, unassignedMaterials };
    });
    const editing = partDialog?.mode === 'edit';
    setPartDialog(null);
    setToast({ tone: 'success', message: editing ? 'Part details updated.' : 'Part added to the shopping list.' });
  };

  const deletePart = (partId) => {
    updateActiveProject((project) => ({
      ...project,
      unassignedMaterials: (project.unassignedMaterials || []).filter((part) => part.id !== partId),
      tasks: project.tasks.map((task) => ({
        ...task,
        materials: (task.materials || []).filter((part) => part.id !== partId),
      })),
    }));
    setPartDialog(null);
    setToast({ tone: 'neutral', message: 'Part removed from the project.' });
  };

  const saveProject = (project) => {
    const exists = workspace.projects.some((candidate) => candidate.id === project.id);
    setWorkspace((current) => ({
      ...current,
      activeProjectId: project.id,
      projects: exists
        ? current.projects.map((candidate) => candidate.id === project.id ? project : candidate)
        : [...current.projects, project],
    }));
    setProjectDialog(null);
    setView('tasks');
    setToast({ tone: 'success', message: exists ? 'Project details updated.' : 'New project is ready.' });
  };

  const deleteProject = (projectId) => {
    setWorkspace((current) => {
      const projects = current.projects.filter((project) => project.id !== projectId);
      return { ...current, projects, activeProjectId: projects[0]?.id || null };
    });
    setProjectDialog(null);
    setPartDialog(null);
    setOpenTaskId(null);
    setToast({ tone: 'neutral', message: 'Project deleted.' });
  };

  const exportBackup = () => {
    const blob = new Blob([JSON.stringify(workspace, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `gearman-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    setToast({ tone: 'success', message: 'Backup downloaded.' });
  };

  const selectedTask = activeProject?.tasks.find((task) => task.id === openTaskId) || null;

  return (
    <div className="app-shell">
      <Sidebar
        workspace={workspace}
        onSelectProject={selectProject}
        onNewProject={() => setProjectDialog({ mode: 'new' })}
        onExport={exportBackup}
        user={session.user}
        onOpenAccount={onOpenAccount}
        open={sidebarOpen}
        onSetOpen={setSidebarOpen}
      />

      <main className="main-content">
        {activeProject ? (
          <>
            <header className="project-header">
              <div className="project-header__title">
                <div className="project-kicker">
                  <span className="project-dot" style={{ '--project-color': activeProject.color }} />
                  {activeProject.vehicle || 'Workshop project'}
                </div>
                <div className="project-heading-row">
                  <div>
                    <h1>{activeProject.name}</h1>
                    {activeProject.description && <p>{activeProject.description}</p>}
                  </div>
                  <div className="project-header__actions">
                    <span className={`save-state save-state--${saveStatus}`}>
                      {saveStatus === 'saving' && <Clock3 size={14} />}
                      {saveStatus === 'saved' && <Check size={14} />}
                      {saveStatus === 'error' && <CloudOff size={14} />}
                      {saveStatus === 'saving' ? 'Saving' : saveStatus === 'saved' ? 'Saved to server' : 'Not saved'}
                    </span>
                    <button className="icon-btn icon-btn--bordered" onClick={() => setProjectDialog({ mode: 'edit', project: activeProject })} aria-label="Project settings">
                      <Settings2 size={18} />
                    </button>
                    <button className="btn btn--primary project-add" onClick={openNewTask}>
                      <Plus size={18} /> Add task
                    </button>
                  </div>
                </div>
              </div>

              <div className="metric-strip">
                <div className="metric metric--progress">
                  <span className="metric__icon"><Gauge size={18} /></span>
                  <div>
                    <span>Overall progress</span>
                    <strong>{metrics.percent}%</strong>
                  </div>
                  <div className="progress-track"><span style={{ width: `${metrics.percent}%` }} /></div>
                </div>
                <div className="metric">
                  <span className="metric__icon metric__icon--ready"><Sparkles size={18} /></span>
                  <div><span>Ready to wrench</span><strong>{metrics.ready}</strong></div>
                </div>
                <div className="metric">
                  <span className="metric__icon metric__icon--blocked"><LockKeyhole size={18} /></span>
                  <div><span>Blocked jobs</span><strong>{metrics.blocked}</strong></div>
                </div>
                <div className="metric">
                  <span className="metric__icon metric__icon--parts"><Package size={18} /></span>
                  <div><span>Parts left to get</span><strong>{metrics.neededCount} · {formatMoney(metrics.neededTotal)}</strong></div>
                </div>
              </div>
            </header>

            <section className="workspace-panel">
              <div className="workspace-toolbar">
                <div className="view-switcher" aria-label="Project view">
                  <button className={view === 'tasks' ? 'view-switcher__active' : ''} onClick={() => setView('tasks')}>
                    <ClipboardList size={17} /> Tasks
                  </button>
                  <button className={view === 'materials' ? 'view-switcher__active' : ''} onClick={() => setView('materials')}>
                    <Package size={17} /> Parts
                  </button>
                </div>

                {view === 'tasks' && (
                  <div className="toolbar-actions">
                    <label className="search-box">
                      <Search size={17} />
                      <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search work orders" />
                      {search && <button onClick={() => setSearch('')} aria-label="Clear search"><X size={15} /></button>}
                    </label>
                    <div className="filter-icon" aria-hidden="true"><SlidersHorizontal size={17} /></div>
                  </div>
                )}
              </div>

              {view === 'tasks' ? (
                <>
                  <div className="filter-row">
                    {FILTERS.map((item) => {
                      const count = item.id === 'all'
                        ? activeProject.tasks.length
                        : item.id === 'ready'
                          ? metrics.ready
                          : item.id === 'blocked'
                            ? metrics.blocked
                            : metrics.complete;
                      return (
                        <button
                          key={item.id}
                          className={filter === item.id ? 'filter-chip filter-chip--active' : 'filter-chip'}
                          onClick={() => setFilter(item.id)}
                        >
                          {item.label}<span>{count}</span>
                        </button>
                      );
                    })}
                  </div>

                  {visibleTasks.length ? (
                    <div className="task-grid">
                      {visibleTasks.map((task) => (
                        <TaskCard
                          key={task.id}
                          task={task}
                          tasks={activeProject.tasks}
                          onOpen={openExistingTask}
                          onToggleDone={toggleTaskDone}
                        />
                      ))}
                      <button className="new-task-card" onClick={openNewTask}>
                        <span><Plus size={22} /></span>
                        <strong>Add another task</strong>
                        <small>Plan the next job</small>
                      </button>
                    </div>
                  ) : (
                    <div className="empty-state">
                      <span className="empty-state__icon">
                        {search ? <Search size={28} /> : filter === 'blocked' ? <LockKeyhole size={28} /> : <CheckCircle2 size={28} />}
                      </span>
                      <h3>{search ? 'Nothing matched that search' : filter === 'all' ? 'The board is empty' : `No ${filter} tasks`}</h3>
                      <p>{search ? 'Try a part name, note, or a different phrase.' : filter === 'done' ? 'The victory lap will show up here.' : 'There is nothing in this lane right now.'}</p>
                      {filter === 'all' && !search && <button className="btn btn--primary" onClick={openNewTask}><Plus size={17} /> Add first task</button>}
                    </div>
                  )}
                </>
              ) : (
                <MaterialsView
                  project={activeProject}
                  onStatusChange={updatePartStatus}
                  onOpenTask={openExistingTask}
                  onEditPart={(entry) => setPartDialog({ mode: 'edit', entry })}
                  onAddPart={() => setPartDialog({ mode: 'new' })}
                />
              )}
            </section>
          </>
        ) : (
          <section className="no-project">
            <span><Wrench size={32} /></span>
            <h1>Roll something into the shop</h1>
            <p>Create a project for a car, bike, boat, room, or anything else that needs a plan.</p>
            <button className="btn btn--primary" onClick={() => setProjectDialog({ mode: 'new' })}><Plus size={17} /> New project</button>
          </section>
        )}
      </main>

      {openTaskId && activeProject && (
        <TaskDrawer
          task={selectedTask}
          tasks={activeProject.tasks}
          isNew={taskIsNew}
          onClose={closeTask}
          onSave={saveTask}
          onDelete={deleteTask}
        />
      )}

      {projectDialog && (
        <ProjectDialog
          project={projectDialog.mode === 'edit' ? projectDialog.project : null}
          onClose={() => setProjectDialog(null)}
          onSave={saveProject}
          onDelete={projectDialog.mode === 'edit' ? deleteProject : null}
        />
      )}

      {partDialog && activeProject && (
        <PartDialog
          project={activeProject}
          entry={partDialog.mode === 'edit' ? partDialog.entry : null}
          onClose={() => setPartDialog(null)}
          onSave={savePart}
          onDelete={deletePart}
        />
      )}

      {saveStatus === 'error' && (
        <div className="persistence-warning">
          <AlertCircle size={17} />
          The server could not save the latest change. Keep this tab open and try another edit after the connection returns.
        </div>
      )}

      {toast && (
        <div className={`toast toast--${toast.tone}`} role="status">
          {toast.tone === 'success' ? <CheckCircle2 size={18} /> : <AlertCircle size={18} />}
          {toast.message}
        </div>
      )}
    </div>
  );
}
