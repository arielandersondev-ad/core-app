"use client";

import { Forager, type Route } from "./Forager";
import { useAnthillPreference, useDisplay } from "./preferences";

export { AnthillSettings } from "./AnthillSettings";

type Chamber = {
  x: number;
  y: number;
  width: number;
  height: number;
  detail?: "seeds" | "trail";
};

const landscape = {
  routes: [
    { path: "M-20 72 H190 Q224 72 224 106 V172 Q224 204 256 204 H296", seconds: 28, offset: 6 },
    {
      path: "M1282 -20 V74 Q1282 106 1250 106 H1070 Q1050 106 1050 126 Q1050 140 1037 140 H1021",
      seconds: 26,
      offset: 12,
      drop: [1009, 140],
    },
    { path: "M-20 296 H92 Q124 296 124 264 V236 Q124 204 156 204 H296", seconds: 25, offset: 18 },
    { path: "M1464 222 H1300 V350 Q1300 386 1280 386 H1256", seconds: 24, offset: 4, drop: [1244, 386] },
    { path: "M-20 448 H55 Q80 448 80 473 Q80 496 96 496 H116", seconds: 15, offset: 7, drop: [128, 496] },
    { path: "M350 924 V726 H318 H170 Q138 726 138 758 V926", seconds: 36, offset: 13 },
    {
      path: "M1078 924 V740 H1328 Q1350 740 1350 762 V790 Q1350 820 1372 820 H1386",
      seconds: 34,
      offset: 19,
      drop: [1398, 820],
    },
    {
      path: "M-20 608 H404 Q436 608 436 640 V656 Q436 688 468 688 H888 Q920 688 920 656 V614 Q920 582 952 582 H1286",
      seconds: 80,
      offset: 40,
    },
  ],
  viewBox: "0 0 1440 900",
  tunnels: [
    "M-20 72 H190 Q224 72 224 106 V172 Q224 204 256 204 H296",
    "M-20 296 H92 Q124 296 124 264 V236 Q124 204 156 204 H296",
    "M124 254 V576 Q124 608 156 608 H350 V694 Q350 726 318 726 H170 Q138 726 138 758 V926",
    "M-20 448 H384 Q416 448 416 416 V394 Q416 362 448 362 H624 Q656 362 656 330 V318 Q656 286 688 286 H1004 Q1036 286 1036 254 V106",
    "M-20 608 H404 Q436 608 436 640 V656 Q436 688 468 688 H888 Q920 688 920 656 V614 Q920 582 952 582 H1286",
    "M350 692 V912 M350 806 H512 Q544 806 544 838 V924",
    "M1036 106 H1250 Q1282 106 1282 74 V-20 M1170 106 V190 Q1170 222 1202 222 H1464",
    "M1300 222 V350 H1160 Q1128 350 1128 382 V418 Q1128 450 1160 450 H1254 Q1286 450 1286 482 V582 H1464",
    "M1300 350 H1464 M1286 582 V708 Q1286 740 1254 740 H1078 V924",
    "M1464 740 H1254 M1078 740 H978 Q946 740 946 772 V820 Q946 852 914 852 H760",
  ],
  chambers: [
    { x: -58, y: -40, width: 250, height: 170, detail: "seeds" },
    { x: 174, y: 154, width: 202, height: 100, detail: "trail" },
    { x: -76, y: 370, width: 336, height: 156, detail: "seeds" },
    { x: 216, y: 566, width: 180, height: 84 },
    { x: -56, y: 704, width: 272, height: 148 },
    { x: 284, y: 762, width: 152, height: 88 },
    { x: 898, y: 42, width: 246, height: 128, detail: "seeds" },
    { x: 1346, y: 160, width: 200, height: 124 },
    { x: 1158, y: 284, width: 244, height: 132, detail: "seeds" },
    { x: 1124, y: 528, width: 238, height: 108, detail: "trail" },
    { x: 996, y: 696, width: 164, height: 88 },
    { x: 1212, y: 684, width: 300, height: 166, detail: "seeds" },
    { x: 690, y: 808, width: 162, height: 88 },
  ],
} satisfies Layout;

type Layout = { routes: Route[]; viewBox: string; tunnels: string[]; chambers: Chamber[] };

const portrait = {
  routes: [
    {
      path: "M506 86 H366 V172 Q366 194 344 194 H112 Q90 194 90 172 V128 Q90 100 68 100 H40",
      seconds: 38,
      offset: 14,
      drop: [28, 100],
    },
    { path: "M504 304 H418 V502 Q418 526 406 526 H392", seconds: 23, offset: 5, drop: [380, 526] },
    { path: "M-20 320 H40 Q62 320 62 342 V560 Q62 582 84 582 H126", seconds: 26, offset: 12 },
    {
      path: "M-8 704 H112 Q134 704 134 726 V806 H200 Q212 806 212 818 H220",
      seconds: 21,
      offset: 3,
      drop: [232, 818],
    },
    {
      path: "M508 806 H290 Q268 806 268 784 V700 Q268 678 290 678 H396 Q418 678 418 656 V502",
      seconds: 41,
      offset: 21,
    },
  ],
  viewBox: "0 0 480 900",
  tunnels: [
    "M-20 84 H136 Q158 84 158 62 V-20 M90 84 V172 Q90 194 112 194 H344 Q366 194 366 172 V86 H506",
    "M366 194 V282 Q366 304 388 304 H504 M418 304 V502 H506",
    "M-20 320 H40 Q62 320 62 342 V560 Q62 582 84 582 H160 Q182 582 182 560 V524 Q182 502 204 502 H418",
    "M62 420 H-20 M418 502 V656 Q418 678 396 678 H290 Q268 678 268 700 V784 Q268 806 290 806 H508",
    "M-8 704 H112 Q134 704 134 726 V926 M134 806 H290 M418 806 V924",
  ],
  chambers: [
    { x: -42, y: 38, width: 164, height: 92, detail: "seeds" },
    { x: 300, y: 154, width: 146, height: 80, detail: "trail" },
    { x: -48, y: 278, width: 142, height: 84 },
    { x: 352, y: 448, width: 176, height: 108, detail: "seeds" },
    { x: 18, y: 546, width: 136, height: 72 },
    { x: 338, y: 642, width: 136, height: 72 },
    { x: -38, y: 652, width: 176, height: 104, detail: "trail" },
    { x: 182, y: 764, width: 152, height: 84, detail: "seeds" },
  ],
} satisfies Layout;

function ChamberShape({ x, y, width, height, detail }: Chamber) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect
        width={width}
        height={height}
        rx={height / 2}
        fill="var(--nest-room)"
        stroke="currentColor"
        strokeWidth="10"
      />
      {detail === "seeds" && (
        <g transform={`translate(${width / 2} ${height - 16})`} fill="var(--nest-seed)">
          <ellipse cx="-22" rx="10" ry="6" transform="rotate(12 -22 0)" />
          <ellipse rx="10" ry="6" transform="rotate(-24)" />
          <ellipse cx="22" rx="10" ry="6" transform="rotate(14 22 0)" />
          <ellipse cx="12" cy="-14" rx="10" ry="6" transform="rotate(-12 12 -14)" />
        </g>
      )}
      {detail === "trail" && (
        <path
          d={`M22 ${height / 2 - 8} c38 -4 ${width / 2} 38 ${width - 44} 14`}
          fill="none"
          stroke="currentColor"
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray="1 14"
        />
      )}
    </g>
  );
}

function Nest({ layout, orientation, animate }: { layout: Layout; orientation: string; animate: boolean }) {
  return (
    <svg
      className={`anthill anthill-${orientation}`}
      viewBox={layout.viewBox}
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      <g className="anthill-map">
        <g stroke="currentColor" strokeWidth="16" strokeLinejoin="round" fill="none">
          {layout.tunnels.map((path) => (
            <path key={path} d={path} />
          ))}
        </g>
        {layout.chambers.map((room) => (
          <ChamberShape key={room.y} {...room} />
        ))}
      </g>
      {animate && layout.routes.map((route) => <Forager key={route.path} {...route} />)}
    </svg>
  );
}

export function AnthillBackground() {
  const { intensity, motion } = useAnthillPreference();
  const display = useDisplay();
  if (intensity === "classic") return null;
  return (
    <div className={`anthill-layer anthill-${intensity}`} aria-hidden="true">
      <Nest layout={landscape} orientation="landscape" animate={motion && display === "landscape"} />
      <Nest layout={portrait} orientation="portrait" animate={motion && display === "portrait"} />
    </div>
  );
}
