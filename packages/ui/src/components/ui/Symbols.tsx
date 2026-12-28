import type { ButtonHTMLAttributes } from "react";
import { Icons } from "./Icons";

export { Icons };

const paths = {
  edit: "M4 16 17 3a2.83 2.83 0 0 1 4 4L8 20l-5 1z M14 6l4 4",
  trash: "M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7",
  copy: "M9 9h12v12H9zM5 15H3V3h12v2",
  download: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
  refresh: "M21 10a9 9 0 0 0-16-4L3 9m0-6v6h6M3 14a9 9 0 0 0 16 4l2-3m0 6v-6h-6",
  back: "M20 12H4m7-7-7 7 7 7",
  forward: "M4 12h16m-7-7 7 7-7 7",
  open: "M5 19 19 5M6 5h13v13",
  more: "M5 12h.1m6.9 0h.1m6.9 0h.1",
  close: "M6 6l12 12M6 18 18 6",
  grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  list: "M3 5h1m4 0h13M3 12h1m4 0h13M3 19h1m4 0h13",
  health: "M12 21 4 13C-3 5 7 0 12 7c5-7 15-2 8 6zM3 12h5l2-3 3 6 2-3h6",
  folder: "M2 6a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v10H2zM2 11h20",
  notes: "M9 5H5v16h14V5h-4M9 3h6v4H9zM12 11v6m-3-3h6",
  quote: "M5 2h10l4 4v16H5zM14 2v5h5M12 9v10m2-8h-3a1.5 1.5 0 0 0 0 3h2a1.5 1.5 0 0 1 0 3h-3",
  wallet: "M20 8H5a2 2 0 0 1 0-4h13v4M3 6v12q0 2 2 2h15V8m1 4h-6v4h6z",
  pay: "M3 6h12M3 10h11M6 15h3M13 19H3V6m15 7v8m-4-4h8",
  chair: "M3 4l4 10h8l5 5M7 10h5M10 14v6m-4 0h8M6 5l2 4",
  waiting: "M5 10V6q0-2 2-2h10q2 0 2 2v4M3 10h4v4h10v-4h4v8H3zM6 18v2m12-2v2",
  complete: "M2 12l5 5L17 6m-6 9 2 2 9-10",
  absent: "M3 21v-3q0-4 4-4h5M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M16 14l6 6m-6 0 6-6",
  cancel: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M6 6l12 12",
  addUser: "M3 21v-3q0-4 4-4h4q4 0 4 4v3M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M19 8v6m-3-3h6",
  addDate: "M13 21H3V5h17v6M7 3v4m9-4v4M3 10h17m-2 4v8m-4-4h8",
  molar: "M12 5C8 2 2 2 4 10c1 4 2 11 4 11s1-8 4-8 2 8 4 8 3-7 4-11c2-8-4-8-8-5zm0 0 2 1",
  dental: "M11 5C5 1 2 5 4 11c1 4 2 10 4 10s1-8 4-8 2 8 4 8 3-6 4-10M18 2v6m-3-3h6",
  upper: "M3 18C3-1 21-1 21 18h-4c0-13-10-13-10 0z",
  lower: "M3 6c0 19 18 19 18 0h-4c0 13-10 13-10 0z",
  both: "M3 11C3 0 21 0 21 11H3zm0 2c0 11 18 11 18 0H3zM9 5v6m6-6v6m-6 2v6m6-6v6",
  ant: "M15 6a3 3 0 1 1-6 0 3 3 0 1 1 6 0M10 4 7 2m7 2 3-2M12 9v5m0-2L5 8m7 4 7-4m-7 4H4m8 0h8m-8 0-7 5m7-5 7 5M16 18a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
  receipt: "M5 3h14v18l-4-2-3 2-3-2-4 2zM9 8h6M9 12h6",
  image: "M3 3h18v18H3zM3 16l5-5 4 4 3-3 6 6M16 7h.1",
  switch: "M3 8h17l-4-4M21 16H4l4 4",
  key: "M14 12a5.5 5.5 0 1 0-2-2L3 19v2h5v-3h3v-3zM17 7h.1",
};
const reused = {
  monitor: Icons.monitor,
  eye: Icons.eye,
  eyeOff: Icons.eyeOff,
  shield: Icons.shield,
  user: Icons.user,
  users: Icons.users,
  building: Icons.building,
  pin: Icons.mapPin,
  phone: Icons.phone,
  mail: Icons.mail,
  calendar: Icons.calendar,
  clock: Icons.clock,
  check: Icons.check,
  plus: Icons.plus,
  lock: Icons.lock,
  settings: Icons.settings,
  logout: Icons.logout,
  whatsapp: Icons.whatsappReal,
  warning: Icons.alertTriangle,
  left: Icons.chevronLeft,
  right: Icons.chevronRight,
  filter: Icons.filter,
  search: Icons.search,
};
export type SymbolName = keyof typeof paths | keyof typeof reused | "google" | "googleCalendar" | "dentistry";
export const symbolNames = [
  ...Object.keys(paths),
  ...Object.keys(reused),
  "google",
  "googleCalendar",
  "dentistry",
] as SymbolName[];

export function Icon({ name, size = 18 }: { name: SymbolName; size?: number }) {
  const dimensions = { width: size, height: size, "aria-hidden": true, focusable: false, className: "ui-symbol" };
  // https://upload.wikimedia.org/wikipedia/commons/a/a5/Google_Calendar_icon_%282020%29.svg
  if (name === "googleCalendar")
    return (
      <svg {...dimensions} viewBox="0 0 200 200">
        {" "}
        <g>
          {" "}
          <g transform="translate(3.75 3.75)">
            {" "}
            <path
              fill="#FFFFFF"
              d="M148.882,43.618l-47.368-5.263l-57.895,5.263L38.355,96.25l5.263,52.632l52.632,6.579l52.632-6.579 l5.263-53.947L148.882,43.618z"
            />{" "}
            <path
              fill="#1A73E8"
              d="M65.211,125.276c-3.934-2.658-6.658-6.539-8.145-11.671l9.132-3.763c0.829,3.158,2.276,5.605,4.342,7.342 c2.053,1.737,4.553,2.592,7.474,2.592c2.987,0,5.553-0.908,7.697-2.724s3.224-4.132,3.224-6.934c0-2.868-1.132-5.211-3.395-7.026 s-5.105-2.724-8.5-2.724h-5.276v-9.039H76.5c2.921,0,5.382-0.789,7.382-2.368c2-1.579,3-3.737,3-6.487 c0-2.447-0.895-4.395-2.684-5.855s-4.053-2.197-6.803-2.197c-2.684,0-4.816,0.711-6.395,2.145s-2.724,3.197-3.447,5.276 l-9.039-3.763c1.197-3.395,3.395-6.395,6.618-8.987c3.224-2.592,7.342-3.895,12.342-3.895c3.697,0,7.026,0.711,9.974,2.145 c2.947,1.434,5.263,3.421,6.934,5.947c1.671,2.539,2.5,5.382,2.5,8.539c0,3.224-0.776,5.947-2.329,8.184 c-1.553,2.237-3.461,3.947-5.724,5.145v0.539c2.987,1.25,5.421,3.158,7.342,5.724c1.908,2.566,2.868,5.632,2.868,9.211 s-0.908,6.776-2.724,9.579c-1.816,2.803-4.329,5.013-7.513,6.618c-3.197,1.605-6.789,2.421-10.776,2.421 C73.408,129.263,69.145,127.934,65.211,125.276z"
            />{" "}
            <path
              fill="#1A73E8"
              d="M121.25,79.961l-9.974,7.25l-5.013-7.605l17.987-12.974h6.895v61.197h-9.895L121.25,79.961z"
            />{" "}
            <path
              fill="#EA4335"
              d="M148.882,196.25l47.368-47.368l-23.684-10.526l-23.684,10.526l-10.526,23.684L148.882,196.25z"
            />{" "}
            <path fill="#34A853" d="M33.092,172.566l10.526,23.684h105.263v-47.368H43.618L33.092,172.566z" />{" "}
            <path
              fill="#4285F4"
              d="M12.039-3.75C3.316-3.75-3.75,3.316-3.75,12.039v136.842l23.684,10.526l23.684-10.526V43.618h105.263 l10.526-23.684L148.882-3.75H12.039z"
            />{" "}
            <path
              fill="#188038"
              d="M-3.75,148.882v31.579c0,8.724,7.066,15.789,15.789,15.789h31.579v-47.368H-3.75z"
            />{" "}
            <path fill="#FBBC04" d="M148.882,43.618v105.263h47.368V43.618l-23.684-10.526L148.882,43.618z" />{" "}
            <path
              fill="#1967D2"
              d="M196.25,43.618V12.039c0-8.724-7.066-15.789-15.789-15.789h-31.579v47.368H196.25z"
            />{" "}
          </g>{" "}
        </g>{" "}
      </svg>
    );
  // https://www.gstatic.com/images/branding/productlogos/googleg/v6/24px.svg
  if (name === "google")
    return (
      <svg {...dimensions} viewBox="0 0 24 24">
        <path
          d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
          fill="#4285F4"
        />
        <path
          d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
          fill="#34A853"
        />
        <path
          d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
          fill="#FBBC05"
        />
        <path
          d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
          fill="#EA4335"
        />
        <path d="M1 1h22v22H1z" fill="none" />
      </svg>
    );
  if (name === "dentistry")
    return (
      <svg {...dimensions} viewBox="0 0 100 100" fill="var(--dentistry-mark, #397540)">
        <path d="M5 1C26 26 41 17 54 27C69 38 74 20 86 25C99 31 88 58 81 79C76 94 74 99 69 99C61 99 65 72 52 72C39 72 42 99 34 99C27 99 25 84 13 47Q26 57 44 48Q5 48 4 24Q13 34 34 36Q4 25 5 1Z" />
        <path fill="#ad8051" d="M56 25Q77 5 87 23C74 16 69 31 56 25Z" />
      </svg>
    );
  if (name in reused)
    return (
      <span className="ui-symbol" aria-hidden="true" style={{ width: size, height: size }}>
        {reused[name as keyof typeof reused]}
      </span>
    );
  return (
    <svg
      {...dimensions}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={name === "more" ? 3.5 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name as keyof typeof paths]} />
    </svg>
  );
}

export function IconButton({
  name,
  label,
  ...props
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "name" | "children"> & { name: SymbolName; label: string }) {
  return (
    <button
      type="button"
      {...props}
      className={`ui-icon-action ${props.className ?? ""}`}
      aria-label={label}
      title={label}
    >
      <Icon name={name} />
    </button>
  );
}
