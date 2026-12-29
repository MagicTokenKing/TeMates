import { NavLink, Link, Outlet } from 'react-router-dom';
import { AudioLines, LayoutDashboard, NotebookText, Settings2, Sparkles, Video } from 'lucide-react';
import { useApp } from '../lib/app-context';
import { BrandLockup } from './Logo';

const NAV_ITEMS = [
  { to: '/', label: '工作台', icon: LayoutDashboard, end: true },
  { to: '/meetings', label: '会议记录', icon: NotebookText, end: false },
  { to: '/settings', label: '设置', icon: Settings2, end: false }
];

export function Sidebar() {
  const { settings, meetings } = useApp();
  const llmReady = settings !== null && (settings.llm.preset === 'ollama' || settings.llm.hasApiKey) && Boolean(settings.llm.baseUrl);
  const asrReady = settings !== null && (settings.asr.preset === 'local' || settings.asr.hasApiKey) && Boolean(settings.asr.baseUrl || settings.asr.preset === 'local');
  const teamsReady = Boolean(settings?.teams.graphConnected || settings?.teams.icsUrl);
  const version = settings?.general.version ?? '1.0.0';

  return (
    <aside className="sidebar">
      <Link to="/" className="sidebar-brand" aria-label="TeMates 首页">
        <BrandLockup />
      </Link>

      <nav className="sidebar-nav" aria-label="主导航">
        <div className="sidebar-section-label">MENU</div>
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `nav-item ${isActive ? 'nav-item-active' : ''}`}>
              <Icon size={18} strokeWidth={1.8} />
              <span>{item.label}</span>
              {item.to === '/meetings' && meetings.length > 0 && <span className="nav-count">{meetings.length}</span>}
            </NavLink>
          );
        })}
      </nav>

      <div className="sidebar-spacer" />

      <section className="side-status" aria-label="服务状态">
        <div className="side-status-title">SERVICE STATUS</div>
        <div className="side-status-row">
          <Sparkles size={13} />
          <span>AI 纪要</span>
          <span className={`status-word ${llmReady ? 'is-ready' : 'is-warn'}`}>{llmReady ? '已配置' : '基础模式'}</span>
        </div>
        <div className="side-status-row">
          <AudioLines size={13} />
          <span>语音转写</span>
          <span className={`status-word ${asrReady ? 'is-ready' : 'is-warn'}`}>{asrReady ? '已配置' : '未配置'}</span>
        </div>
        <div className="side-status-row">
          <Video size={13} />
          <span>Teams 日历</span>
          <span className={`status-word ${teamsReady ? 'is-ready' : 'is-muted'}`}>{teamsReady ? '已连接' : '未连接'}</span>
        </div>
      </section>

      <Link to="/record" className="side-record">
        <span className="side-record-icon">
          <Video size={16} />
        </span>
        <span>
          <strong>开始录制</strong>
          <small>记录当前 Teams 会议</small>
        </span>
      </Link>

      <div className="sidebar-foot">TeMates v{version} · MIT License</div>
    </aside>
  );
}

export function MainShell() {
  return (
    <div className="app-shell">
      <Sidebar />
      <main className="main-area">
        <div className="drag-strip" aria-hidden="true" />
        <Outlet />
      </main>
    </div>
  );
}
