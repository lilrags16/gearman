import {
  Check,
  Database,
  Download,
  LayoutTemplate,
  Menu,
  Plus,
  Settings,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import Logo from './Logo';
import { projectMetrics } from '../lib/utils';

export default function Sidebar({
  workspace,
  onSelectProject,
  onNewProject,
  onExport,
  onOpenTemplates,
  onOpenCrew,
  user,
  onOpenAccount,
  open,
  onSetOpen,
}) {
  return (
    <>
      <button className="mobile-menu" onClick={() => onSetOpen(true)} aria-label="Open project menu">
        <Menu size={22} />
      </button>
      <aside className={`sidebar ${open ? 'sidebar--open' : ''}`}>
        <div className="sidebar__top">
          <Logo />
          <button className="icon-btn sidebar__close" onClick={() => onSetOpen(false)} aria-label="Close project menu">
            <X size={20} />
          </button>
        </div>

        <div className="sidebar__section-label">
          <span>Projects</span>
          <span className="sidebar__count">{workspace.projects.length}</span>
        </div>

        <nav className="project-list" aria-label="Projects">
          {workspace.projects.map((project) => {
            const metrics = projectMetrics(project);
            const active = project.id === workspace.activeProjectId;
            return (
              <button
                className={`project-switcher ${active ? 'project-switcher--active' : ''}`}
                key={project.id}
                onClick={() => {
                  onSelectProject(project.id);
                  onSetOpen(false);
                }}
              >
                <span className="project-switcher__icon" style={{ '--project-color': project.color }}>
                  {metrics.percent === 100 ? <Check size={15} /> : project.name.charAt(0).toUpperCase()}
                </span>
                <span className="project-switcher__text">
                  <strong>{project.name}</strong>
                  <span>{metrics.complete} of {metrics.total} jobs done{project.collaboration ? ' · Shared' : ''}</span>
                </span>
                <span className="project-switcher__percent">{metrics.percent}%</span>
              </button>
            );
          })}
        </nav>

        <button className="sidebar__new" onClick={onNewProject}>
          <Plus size={17} />
          New project
        </button>

        <div className="sidebar__footer">
          <button className="sidebar__utility" onClick={() => {
            onOpenTemplates();
            onSetOpen(false);
          }}>
            <LayoutTemplate size={17} />
            Task templates
          </button>
          {workspace.projects.length > 0 && (
            <button className="sidebar__utility" onClick={() => {
              onOpenCrew();
              onSetOpen(false);
            }}>
              <Users size={17} />
              Project crew
            </button>
          )}
          <button className="sidebar__utility" onClick={onExport}>
            <Download size={17} />
            Export backup
          </button>
          <button className="sidebar__account" onClick={() => {
            onOpenAccount();
            onSetOpen(false);
          }}>
            <span className="sidebar__avatar"><UserRound size={17} /></span>
            <span>
              <strong>{user.displayName}</strong>
              Account & passkeys
            </span>
            <Settings size={16} />
          </button>
          <div className="local-note">
            <Database size={16} />
            <span>
              <strong>Synced to the server</strong>
              SQLite-backed project storage
            </span>
          </div>
        </div>
      </aside>
      {open && <button className="sidebar-scrim" onClick={() => onSetOpen(false)} aria-label="Close menu" />}
    </>
  );
}
