import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CheckCircle2, CircleAlert, Info, X } from 'lucide-react';
import type { Meeting, PublicSettings } from '../../shared/types';
import { api, errorText } from './api';
import { sortByStartDesc } from './ui';

export type ToastTone = 'success' | 'error' | 'info';

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

interface AppContextValue {
  settings: PublicSettings | null;
  meetings: Meeting[];
  loading: boolean;
  loadError: string | null;
  refreshAll: () => Promise<void>;
  refreshMeetings: () => Promise<void>;
  refreshSettings: () => Promise<void>;
  upsertMeeting: (meeting: Meeting) => void;
  removeMeetingLocal: (id: string) => void;
  notify: (message: string, tone?: ToastTone) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp must be used inside AppProvider');
  return context;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastId = useRef(0);

  const upsertMeeting = useCallback((meeting: Meeting) => {
    setMeetings((previous) => {
      const exists = previous.some((item) => item.id === meeting.id);
      const next = exists ? previous.map((item) => (item.id === meeting.id ? meeting : item)) : [meeting, ...previous];
      return sortByStartDesc(next);
    });
  }, []);

  const removeMeetingLocal = useCallback((id: string) => {
    setMeetings((previous) => previous.filter((item) => item.id !== id));
  }, []);

  const notify = useCallback((message: string, tone: ToastTone = 'info') => {
    toastId.current += 1;
    const id = toastId.current;
    setToasts((previous) => [...previous, { id, message, tone }]);
    window.setTimeout(
      () => {
        setToasts((previous) => previous.filter((toast) => toast.id !== id));
      },
      tone === 'error' ? 6500 : 3600
    );
  }, []);

  const refreshMeetings = useCallback(async () => {
    const list = await api.meetings.list();
    setMeetings(sortByStartDesc(list));
  }, []);

  const refreshSettings = useCallback(async () => {
    const next = await api.settings.get();
    setSettings(next);
  }, []);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [nextSettings, list] = await Promise.all([api.settings.get(), api.meetings.list()]);
      setSettings(nextSettings);
      setMeetings(sortByStartDesc(list));
    } catch (error) {
      setLoadError(errorText(error));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    return api.app.onMeetingUpdated(upsertMeeting);
  }, [upsertMeeting]);

  const value = useMemo<AppContextValue>(
    () => ({
      settings,
      meetings,
      loading,
      loadError,
      refreshAll,
      refreshMeetings,
      refreshSettings,
      upsertMeeting,
      removeMeetingLocal,
      notify
    }),
    [settings, meetings, loading, loadError, refreshAll, refreshMeetings, refreshSettings, upsertMeeting, removeMeetingLocal, notify]
  );

  return (
    <AppContext.Provider value={value}>
      {children}
      <div className="toast-viewport" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} className={`toast toast-${toast.tone}`} role="status">
            {toast.tone === 'success' ? <CheckCircle2 size={17} /> : toast.tone === 'error' ? <CircleAlert size={17} /> : <Info size={17} />}
            <span>{toast.message}</span>
            <button
              type="button"
              className="toast-close"
              aria-label="关闭提示"
              onClick={() => setToasts((previous) => previous.filter((item) => item.id !== toast.id))}
            >
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
}
