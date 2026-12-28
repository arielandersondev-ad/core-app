"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Icon } from "./Symbols";

const tones = {
  success: { icon: "check", duration: 4000 },
  info: { icon: "notes", duration: 5000 },
  warning: { icon: "warning", duration: 7000 },
  danger: { icon: "cancel", duration: 0 },
  pending: { icon: "refresh", duration: 0 },
} as const;

type Tone = keyof typeof tones;
type Action = { label: string; run: () => void };
type Notice = { id: number; message: string; tone: Tone; action?: Action };
type Notifications = {
  pushToast: (message: string, tone?: Tone, action?: Action) => number;
  dismissToast: (id: number) => void;
};
const Context = createContext<Notifications | null>(null);

export function useToasts() {
  const context = useContext(Context);
  if (!context) throw new Error("Falta NotificationProvider");
  return context;
}

export function enqueue(queue: Notice[], notice: Notice) {
  const duplicate = queue.findIndex(
    (item) => item.message === notice.message && item.tone === notice.tone && !item.action && !notice.action,
  );
  if (duplicate < 0 || notice.tone === "pending") return [...queue, notice];
  return queue.map((item, index) => (index === duplicate ? notice : item));
}

function Toast({ notice }: { notice: Notice }) {
  const { dismissToast } = useToasts();
  const { id, message, tone, action } = notice;
  const { icon, duration } = tones[tone];
  const remaining = useRef<number>(duration);
  const [hover, setHover] = useState(false);
  const [focused, setFocused] = useState(false);
  const paused = hover || focused;

  useEffect(() => {
    if (!duration || paused || action) return;
    let started: number;
    let timer: number | undefined;
    function stop() {
      if (timer === undefined) return;
      window.clearTimeout(timer);
      timer = undefined;
      remaining.current = Math.max(0, remaining.current - (performance.now() - started));
    }
    function sync() {
      if (document.hidden) return stop();
      if (timer !== undefined) return;
      started = performance.now();
      timer = window.setTimeout(() => dismissToast(id), remaining.current);
    }
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", sync);
    };
  }, [id, duration, paused, dismissToast, action]);

  return (
    <div
      className="ui-toast"
      data-tone={tone}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
    >
      <Icon name={icon} size={20} />
      <div>
        <p role={tone === "danger" ? "alert" : "status"}>{message}</p>
        {action && (
          <button
            type="button"
            className="ui-toast-action"
            onClick={() => {
              dismissToast(id);
              action.run();
            }}
          >
            {action.label}
          </button>
        )}
      </div>
      <button type="button" aria-label="Cerrar notificación" onClick={() => dismissToast(id)}>
        <Icon name="close" />
      </button>
    </div>
  );
}

export function NotificationProvider({ children }: { children: ReactNode }) {
  const [queue, setQueue] = useState<Notice[]>([]);
  const sequence = useRef(0);
  const dismissToast = useCallback((id: number) => {
    setQueue((items) => items.filter((item) => item.id !== id));
  }, []);
  const pushToast = useCallback<Notifications["pushToast"]>((message, tone = "success", action) => {
    const id = ++sequence.current;
    setQueue((items) => enqueue(items, { id, message, tone, action }));
    return id;
  }, []);
  const value = useMemo(() => ({ pushToast, dismissToast }), [pushToast, dismissToast]);

  return (
    <Context.Provider value={value}>
      {children}
      {queue.length > 0 && (
        <aside className="ui-notifications" aria-label="Notificaciones">
          {queue.map((notice) => (
            <Toast key={notice.id} notice={notice} />
          ))}
        </aside>
      )}
    </Context.Provider>
  );
}
