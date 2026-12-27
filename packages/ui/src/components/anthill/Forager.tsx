export type Route = {
  path: string;
  seconds: number;
  offset: number;
  drop?: [number, number];
};

// El último tramo es horizontal. La semilla queda a 12 unidades del centro.
export function Forager({ path, seconds, offset, drop }: Route) {
  const cycle = { dur: `${seconds}s`, begin: `-${offset}s`, repeatCount: "indefinite" };
  return (
    <g fill="var(--foreground)">
      <g>
        <animateMotion
          {...cycle}
          path={path}
          rotate="auto"
          calcMode="linear"
          keyPoints="0;1;1"
          keyTimes="0;0.84;1"
        />
        <animate {...cycle} attributeName="opacity" values="0;1;1;0;0" keyTimes="0;0.03;0.84;0.88;1" />
        <ellipse cx="-5" rx="4.5" ry="3.2" />
        <ellipse rx="2.7" ry="2" />
        <circle cx="5" r="2.8" />
        <g fill="none" stroke="var(--foreground)" strokeWidth="1.15" strokeLinecap="round">
          <path d="M6 -1 L8 -4 L11 -5 M6 1 L8 4 L11 5" />
          <path d="M-2 0 L-4 -4 L-7 -6 M0 0 L1 4 L0 6 M2 0 L4 -4 L6 -5">
            <animateTransform
              attributeName="transform"
              type="translate"
              values="-1 0;1 0;-1 0"
              dur=".55s"
              repeatCount="indefinite"
            />
          </path>
          <path d="M-2 0 L-4 4 L-7 6 M0 0 L1 -4 L0 -6 M2 0 L4 4 L6 5">
            <animateTransform
              attributeName="transform"
              type="translate"
              values="1 0;-1 0;1 0"
              dur=".55s"
              repeatCount="indefinite"
            />
          </path>
        </g>
        {drop && (
          <ellipse cx="12" rx="5" ry="3.5" fill="var(--nest-seed)">
            <animate {...cycle} attributeName="opacity" values="1;0" keyTimes="0;0.84" calcMode="discrete" />
          </ellipse>
        )}
      </g>
      {drop && (
        <ellipse cx={drop[0]} cy={drop[1]} rx="5" ry="3.5" fill="var(--nest-seed)">
          <animate
            {...cycle}
            attributeName="opacity"
            values="0;1;1;0"
            keyTimes="0;0.84;0.97;1"
            calcMode="discrete"
          />
        </ellipse>
      )}
    </g>
  );
}
