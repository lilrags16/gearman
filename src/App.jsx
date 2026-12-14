import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CalendarDays,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock3,
  CloudOff,
  Gauge,
  History,
  LayoutTemplate,
  LockKeyhole,
  Package,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import ActivityView from './components/ActivityView';
import CalendarView from './components/CalendarView';
import Sidebar from './components/Sidebar';
import TaskCard from './components/TaskCard';
import TaskDrawer from './components/TaskDrawer';
import MaterialsView from './components/MaterialsView';
import PartDialog from './components/PartDialog';
import ProjectDialog from './components/ProjectDialog';
import ShareDialog from './components/ShareDialog';
import TemplateDialog from './components/TemplateDialog';
import { seedWorkspace } from './lib/seed';
import { loadWorkspace, saveWorkspace } from './lib/storage';
import {
  createProjectInvite,
  deleteSharedProject,
  getServerWorkspace,
  leaveSharedProject,
  removeProjectMember,
  saveServerWorkspace,
} from './lib/api';
import { instantiateTemplate, taskToTemplate } from './lib/templates';
import {
  formatMoney,
  isTaskBlocked,
  makeId,
  normalizePart,
  PROCUREMENT_LABELS,
  projectMetrics,
  STATUS_LABELS,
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

function workspaceWithDefaults(value) {
  return {
    ...value,
    version: Math.max(Number(value?.version) || 0, 3),
    projects: Array.isArray(value?.projects) ? value.projects : [],
    templates: Array.isArray(value?.templates) ? value.templates : [],
  };
}

function revisionMap(remote, workspace) {
  return {
    ...Object.fromEntries(
      (workspace?.projects || [])
        .filter((project) => project.collaboration)
        .map((project) => [project.id, project.collaboration.revision]),
    ),
    ...(remote?.sharedRevisions || {}),
  };
}

// Role, member list and revision come from the server. Comparing only stored
// project fields keeps a membership update from looking like a local edit.
function projectPayload(project) {
  const { collaboration: _collaboration, ...payload } = project;
  return JSON.stringify(payload);
}

function sharedBaselineMap(workspace) {
  return Object.fromEntries(
    (workspace?.projects || [])
      .filter((project) => project.collaboration)
      .map((project) => [project.id, projectPayload(project)]),
  );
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
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [view, setView] = useState('tasks');
  const [toast, setToast] = useState(null);
  const [syncConflict, setSyncConflict] = useState(null);
  const hydrated = useRef(false);
  const saveChain = useRef(Promise.resolve());
  const saveSequence = useRef(0);
  // Track what we last read or saved for each shared project. The payload
  // detects local edits and its matching revision guards the next write.
  const sharedRevisions = useRef({});
  const sharedBaselines = useRef({});

  useEffect(() => {
    let active = true;
    hydrated.current = false;
    setLoadError('');
    getServerWorkspace()
      .then(async (remote) => {
        const local = await loadWorkspace(session.user.id).catch(() => null);
        // Only use cached or sample data after the API confirms there is no
        // workspace. A failed fetch must never seed over existing work.
        const nextWorkspace = workspaceWithDefaults(remote.workspace?.projects
          ? remote.workspace
          : local?.projects ? local : copy(seedWorkspace));
        if (!active) return;
        sharedRevisions.current = revisionMap(remote, nextWorkspace);
        sharedBaselines.current = sharedBaselineMap(nextWorkspace);
        setWorkspace(nextWorkspace);
        setSyncConflict(null);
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
    if (!workspace || !hydrated.current || syncConflict) return undefined;
    // Debounce bursts of edits, then send snapshots in order. An older response
    // can update revision bookkeeping, but only the latest save can show "Saved".
    const sequence = ++saveSequence.current;
    const snapshot = copy(workspace);
    const changedProjectIds = snapshot.projects
      .filter((project) => project.collaboration && sharedBaselines.current[project.id] !== projectPayload(project))
      .map((project) => project.id);
    setSaveStatus('saving');
    const timer = window.setTimeout(() => {
      saveWorkspace(snapshot, session.user.id).catch(() => {});
      saveChain.current = saveChain.current
        .catch(() => {})
        .then(() => {
          // Read revisions when this request reaches the front of the queue.
          // An earlier save may have incremented them during the debounce.
          const serverSnapshot = copy(snapshot);
          serverSnapshot.projects = serverSnapshot.projects.map((project) => project.collaboration
            ? {
                ...project,
                collaboration: {
                  ...project.collaboration,
                  revision: sharedRevisions.current[project.id] ?? project.collaboration.revision,
                },
              }
            : project);
          return saveServerWorkspace(session.csrfToken, serverSnapshot, changedProjectIds);
        })
        .then((result) => {
          // Only advance baselines for projects listed as changed. Adopting
          // a crewmate's newer revision without their edits could let the next
          // local save overwrite those edits. Ask for a reload in that case.
          const serverBaselines = sharedBaselineMap(result.workspace);
          for (const projectId of changedProjectIds) {
            if (result.sharedRevisions?.[projectId] !== undefined) {
              sharedRevisions.current[projectId] = result.sharedRevisions[projectId];
            }
            if (serverBaselines[projectId] !== undefined) {
              sharedBaselines.current[projectId] = serverBaselines[projectId];
            }
          }
          const changedIds = new Set(changedProjectIds);
          const newerProjectId = Object.entries(result.sharedRevisions || {})
            .find(([projectId, revision]) => !changedIds.has(projectId)
              && sharedRevisions.current[projectId] !== undefined
              && revision !== sharedRevisions.current[projectId])?.[0];
          if (newerProjectId) {
            setSyncConflict({
              projectId: newerProjectId,
              message: 'A newer copy of this shared project is available. Reload it before making more changes.',
            });
            setSaveStatus('conflict');
            return;
          }
          if (sequence === saveSequence.current) setSaveStatus('saved');
        })
        .catch((error) => {
          if (error.status === 401) onSessionExpired();
          else if (error.status === 409 && ['PROJECT_CONFLICT', 'PROJECT_ACCESS_CHANGED'].includes(error.code)) {
            setSyncConflict({
              projectId: error.projectId,
              message: error.message,
            });
            setSaveStatus('conflict');
          }
          else if (sequence === saveSequence.current) setSaveStatus('error');
        });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [workspace, session.csrfToken, session.user.id, onSessionExpired, syncConflict]);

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
  const activeMembers = activeProject?.collaboration?.members || [
    { ...session.user, role: 'owner' },
  ];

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

  const activityEvent = (type, summary, taskId = '') => ({
    id: makeId('activity'),
    type,
    summary,
    taskId,
    actorId: session.user.id,
    actorName: session.user.displayName,
    createdAt: new Date().toISOString(),
  });

  // History travels inside the project on every save, so bound its size.
  const withActivity = (project, event) => event ? {
    ...project,
    activity: [event, ...(project.activity || [])].slice(0, 300),
  } : project;

  // A reload or membership change replaces the entire local workspace.
  // After leaving the last shared project, null means an empty workspace.
  const applyServerWorkspace = (result) => {
    if (!result) return;
    const next = workspaceWithDefaults(result.workspace || {
      version: 3,
      activeProjectId: null,
      projects: [],
      templates: [],
    });
    sharedRevisions.current = revisionMap(result, next);
    sharedBaselines.current = sharedBaselineMap(next);
    setWorkspace(next);
    setSyncConflict(null);
    setSaveStatus('saved');
    saveWorkspace(next, session.user.id).catch(() => {});
  };

  const reloadLatestWorkspace = async () => {
    try {
      const result = await getServerWorkspace();
      applyServerWorkspace(result);
      setToast({ tone: 'success', message: 'Loaded the latest shared project from the server.' });
    } catch (error) {
      if (error.status === 401) onSessionExpired();
      else setToast({ tone: 'neutral', message: error.message || 'The latest project could not be loaded.' });
    }
  };

  const updateProject = (projectId, updater, event = null) => {
    setWorkspace((current) => ({
      ...current,
      projects: current.projects.map((project) =>
        project.id === projectId
          ? withActivity(typeof updater === 'function' ? updater(project) : updater, event)
          : project,
      ),
    }));
  };

  const updateActiveProject = (updater, event = null) => {
    if (!activeProject) return;
    updateProject(activeProject.id, updater, event);
  };

  const selectProject = (projectId) => {
    setWorkspace((current) => ({ ...current, activeProjectId: projectId }));
    setOpenTaskId(null);
    setPartDialog(null);
    setShareOpen(false);
    setTemplatesOpen(false);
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
    const previous = activeProject.tasks.find((candidate) => candidate.id === task.id);
    const normalizedTask = {
      ...task,
      assigneeId: task.assigneeId || '',
      materials: (task.materials || []).map(normalizePart),
    };
    const assignee = activeMembers.find((member) => member.id === normalizedTask.assigneeId);
    const event = taskIsNew
      ? activityEvent('task', `added “${normalizedTask.title}”`, normalizedTask.id)
      : previous?.status !== normalizedTask.status
        ? activityEvent('completion', `moved “${normalizedTask.title}” to ${STATUS_LABELS[normalizedTask.status].toLowerCase()}`, normalizedTask.id)
        : previous?.assigneeId !== normalizedTask.assigneeId
          ? activityEvent('crew', `${assignee ? `assigned “${normalizedTask.title}” to ${assignee.displayName}` : `unassigned “${normalizedTask.title}”`}`, normalizedTask.id)
          : (normalizedTask.comments || []).length > (previous?.comments || []).length
            ? activityEvent('task', `added a shop note to “${normalizedTask.title}”`, normalizedTask.id)
            : activityEvent('task', `updated “${normalizedTask.title}”`, normalizedTask.id);
    updateActiveProject((project) => ({
      ...project,
      tasks: taskIsNew
        ? [...project.tasks, normalizedTask]
        : project.tasks.map((current) => (current.id === normalizedTask.id ? normalizedTask : current)),
    }), event);
    closeTask();
    setToast({ tone: 'success', message: taskIsNew ? 'Task added to the board.' : 'Work order saved.' });
  };

  const deleteTask = (taskId) => {
    const removedTitle = activeProject.tasks.find((task) => task.id === taskId)?.title || 'a task';
    updateActiveProject((project) => {
      // Keep purchases on the general list and remove dangling prerequisites
      // in the same edit so the parts totals and Ready filter stay consistent.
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
    }, activityEvent('task', `removed “${removedTitle}”`));
    closeTask();
    setToast({ tone: 'neutral', message: 'Task removed. Its parts remain in the general project list.' });
  };

  const toggleTaskDone = (taskId) => {
    let newlyReady = [];
    const target = activeProject.tasks.find((task) => task.id === taskId);
    const nextDone = target?.status !== 'done';
    updateActiveProject((project) => {
      // Compare both states so we announce a job only when its last blocker clears.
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
    }, activityEvent(
      'completion',
      `${nextDone ? 'completed' : 'reopened'} “${target?.title || 'a task'}”`,
      taskId,
    ));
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
    const part = [
      ...(activeProject.unassignedMaterials || []),
      ...activeProject.tasks.flatMap((task) => task.materials || []),
    ].find((material) => material.id === materialId);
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
    }), activityEvent('part', `marked “${part?.name || 'a part'}” ${PROCUREMENT_LABELS[procurement].toLowerCase()}`, taskId));
  };

  const savePart = ({ part, taskId }) => {
    const normalized = normalizePart(part);
    updateActiveProject((project) => {
      // A part belongs to one list at a time. Remove the old placement by ID
      // before inserting it on the new task or falling back to General project.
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
    }, activityEvent(
      'part',
      `${partDialog?.mode === 'edit' ? 'updated' : 'added'} “${normalized.name || 'untitled part'}”${taskId ? ' on a work order' : ' to the general parts list'}`,
      taskId,
    ));
    const editing = partDialog?.mode === 'edit';
    setPartDialog(null);
    setToast({ tone: 'success', message: editing ? 'Part details updated.' : 'Part added to the shopping list.' });
  };

  const deletePart = (partId) => {
    const part = [
      ...(activeProject.unassignedMaterials || []),
      ...activeProject.tasks.flatMap((task) => task.materials || []),
    ].find((material) => material.id === partId);
    updateActiveProject((project) => ({
      ...project,
      unassignedMaterials: (project.unassignedMaterials || []).filter((part) => part.id !== partId),
      tasks: project.tasks.map((task) => ({
        ...task,
        materials: (task.materials || []).filter((part) => part.id !== partId),
      })),
    }), activityEvent('part', `removed “${part?.name || 'a part'}”`));
    setPartDialog(null);
    setToast({ tone: 'neutral', message: 'Part removed from the project.' });
  };

  const saveProject = (project) => {
    const exists = workspace.projects.some((candidate) => candidate.id === project.id);
    const event = activityEvent('project', exists ? 'updated the project details' : 'created the project');
    setWorkspace((current) => ({
      ...current,
      activeProjectId: project.id,
      projects: exists
        ? current.projects.map((candidate) => candidate.id === project.id ? withActivity(project, event) : candidate)
        : [...current.projects, withActivity(project, event)],
    }));
    setProjectDialog(null);
    setView('tasks');
    setToast({ tone: 'success', message: exists ? 'Project details updated.' : 'New project is ready.' });
  };

  const deleteProject = async (projectId) => {
    const project = workspace.projects.find((candidate) => candidate.id === projectId);
    if (project?.collaboration) {
      try {
        const result = project.collaboration.role === 'owner'
          ? await deleteSharedProject(session.csrfToken, projectId)
          : await leaveSharedProject(session.csrfToken, projectId);
        applyServerWorkspace(result);
        setProjectDialog(null);
        setPartDialog(null);
        setOpenTaskId(null);
        setToast({
          tone: 'neutral',
          message: project.collaboration.role === 'owner' ? 'Shared project deleted for the whole crew.' : 'You left the shared project.',
        });
      } catch (error) {
        if (error.status === 401) onSessionExpired();
        else setToast({ tone: 'neutral', message: error.message || 'The shared project could not be removed.' });
      }
      return;
    }
    setWorkspace((current) => {
      const projects = current.projects.filter((project) => project.id !== projectId);
      return { ...current, projects, activeProjectId: projects[0]?.id || null };
    });
    setProjectDialog(null);
    setPartDialog(null);
    setOpenTaskId(null);
    setToast({ tone: 'neutral', message: 'Project deleted.' });
  };

  const saveTaskTemplate = (task) => {
    const template = taskToTemplate(task);
    setWorkspace((current) => ({
      ...current,
      templates: [template, ...(current.templates || [])].slice(0, 50),
    }));
    setToast({ tone: 'success', message: `“${template.name}” saved to your templates.` });
  };

  const useTaskTemplate = (template) => {
    const task = instantiateTemplate(template);
    updateActiveProject(
      (project) => ({ ...project, tasks: [...project.tasks, task] }),
      activityEvent('template', `added “${task.title}” from a template`, task.id),
    );
    setTemplatesOpen(false);
    setView('tasks');
    setFilter('all');
    setToast({ tone: 'success', message: `“${task.title}” added with its checklist and parts.` });
  };

  const deleteTaskTemplate = (templateId) => {
    setWorkspace((current) => ({
      ...current,
      templates: (current.templates || []).filter((template) => template.id !== templateId),
    }));
    setToast({ tone: 'neutral', message: 'Template removed.' });
  };

  const createCrewInvite = async (project) => {
    // The first link moves a private project into shared storage. Install
    // the returned membership and revision before recording the history entry.
    const result = await createProjectInvite(session.csrfToken, project);
    applyServerWorkspace(result);
    window.setTimeout(() => {
      updateProject(
        project.id,
        (current) => current,
        activityEvent('crew', 'created a one-time crew invitation'),
      );
    });
    return result;
  };

  const removeCrewMember = async (projectId, userId) => {
    const member = activeProject?.collaboration?.members.find((candidate) => candidate.id === userId);
    const result = await removeProjectMember(session.csrfToken, projectId, userId);
    applyServerWorkspace(result);
    window.setTimeout(() => {
      updateProject(
        projectId,
        (project) => project,
        activityEvent('crew', `removed ${member?.displayName || 'a crew member'} from the project`),
      );
    });
  };

  const leaveCrewProject = async (projectId) => {
    const result = await leaveSharedProject(session.csrfToken, projectId);
    applyServerWorkspace(result);
    setToast({ tone: 'neutral', message: 'You left the shared project.' });
  };

  // Export the in-memory workspace so even a failed save can be recovered
  // manually. Open form drafts have not yet reached this state.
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
        onOpenTemplates={() => setTemplatesOpen(true)}
        onOpenCrew={() => setShareOpen(true)}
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
                  {activeProject.collaboration && <span className="shared-project-badge"><Users size={12} /> Shared with {activeMembers.length}</span>}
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
                      {saveStatus === 'conflict' && <AlertCircle size={14} />}
                      {saveStatus === 'saving' ? 'Saving' : saveStatus === 'saved' ? 'Saved to server' : saveStatus === 'conflict' ? 'Newer copy found' : 'Not saved'}
                    </span>
                    <button className="btn btn--ghost project-crew" onClick={() => setShareOpen(true)}>
                      <Users size={17} /> Crew{activeMembers.length > 1 ? ` · ${activeMembers.length}` : ''}
                    </button>
                    <button className="btn btn--ghost project-template" onClick={() => setTemplatesOpen(true)}>
                      <LayoutTemplate size={17} /> Templates
                    </button>
                    <button className="icon-btn icon-btn--bordered project-refresh" onClick={reloadLatestWorkspace} disabled={saveStatus === 'saving'} aria-label="Refresh projects from server" title="Refresh from server">
                      <RefreshCw size={17} />
                    </button>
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
                  <button className={view === 'calendar' ? 'view-switcher__active' : ''} onClick={() => setView('calendar')}>
                    <CalendarDays size={17} /> Calendar
                  </button>
                  <button className={view === 'activity' ? 'view-switcher__active' : ''} onClick={() => setView('activity')}>
                    <History size={17} /> History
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
                          members={activeMembers}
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
              ) : view === 'materials' ? (
                <MaterialsView
                  project={activeProject}
                  onStatusChange={updatePartStatus}
                  onOpenTask={openExistingTask}
                  onEditPart={(entry) => setPartDialog({ mode: 'edit', entry })}
                  onAddPart={() => setPartDialog({ mode: 'new' })}
                />
              ) : view === 'calendar' ? (
                <CalendarView project={activeProject} onOpenTask={openExistingTask} />
              ) : (
                <ActivityView project={activeProject} onOpenTask={openExistingTask} />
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
          members={activeMembers}
          currentUser={session.user}
          onClose={closeTask}
          onSave={saveTask}
          onDelete={deleteTask}
          onSaveTemplate={saveTaskTemplate}
        />
      )}

      {templatesOpen && activeProject && (
        <TemplateDialog
          templates={workspace.templates}
          onClose={() => setTemplatesOpen(false)}
          onUse={useTaskTemplate}
          onDelete={deleteTaskTemplate}
        />
      )}

      {shareOpen && activeProject && (
        <ShareDialog
          project={activeProject}
          currentUser={session.user}
          onClose={() => setShareOpen(false)}
          onCreateInvite={createCrewInvite}
          onRemoveMember={removeCrewMember}
          onLeaveProject={leaveCrewProject}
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

      {(saveStatus === 'error' || syncConflict) && (
        <div className={`persistence-warning ${syncConflict ? 'persistence-warning--conflict' : ''}`}>
          <AlertCircle size={17} />
          <span>{syncConflict
            ? syncConflict.message
            : 'The server could not save the latest change. Keep this tab open and try another edit after the connection returns.'}</span>
          {syncConflict && <button onClick={reloadLatestWorkspace}><RefreshCw size={15} /> Reload latest</button>}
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
