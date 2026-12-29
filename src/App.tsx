import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Loader2, RotateCcw } from 'lucide-react';
import { AppProvider, useApp } from './lib/app-context';
import { MainShell } from './components/Sidebar';
import { LogoMark } from './components/Logo';
import { HomePage } from './pages/Home';
import { MeetingsPage } from './pages/Meetings';
import { MeetingDetailPage } from './pages/MeetingDetail';
import { RecordPage } from './pages/Record';
import { SettingsPage } from './pages/Settings';

function BootScreen({ error, onRetry }: { error?: string | null; onRetry?: () => void }) {
  return (
    <div className="boot-screen">
      <div className="boot-card">
        <LogoMark size={56} />
        <div className="boot-name">TeMates</div>
        <div className="boot-tagline">MEETING INTELLIGENCE FOR MICROSOFT TEAMS</div>
        {error ? (
          <>
            <p className="boot-error">启动时遇到问题：{error}</p>
            <button type="button" className="btn btn-primary" onClick={onRetry}>
              <RotateCcw size={16} /> 重试
            </button>
          </>
        ) : (
          <div className="boot-loading">
            <Loader2 size={16} className="spin" /> 正在载入本地会议数据…
          </div>
        )}
      </div>
    </div>
  );
}

function AppRoutes() {
  const { loading, loadError, refreshAll } = useApp();
  if (loading) return <BootScreen />;
  if (loadError) return <BootScreen error={loadError} onRetry={() => void refreshAll()} />;
  return (
    <Routes>
      <Route element={<MainShell />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/meetings" element={<MeetingsPage />} />
        <Route path="/meetings/:id" element={<MeetingDetailPage />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Route>
      <Route path="/record" element={<RecordPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <HashRouter>
      <AppProvider>
        <AppRoutes />
      </AppProvider>
    </HashRouter>
  );
}
