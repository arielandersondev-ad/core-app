type Chamber = {
  x: number;
  y: number;
  width: number;
  height: number;
  detail?: "seeds" | "trail";
};

const landscape = {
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

type Layout = { viewBox: string; tunnels: string[]; chambers: Chamber[] };

const portrait = {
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
      <rect width={width} height={height} rx={height / 2} fill="var(--nest-room)" stroke="currentColor" strokeWidth="10" />
      {detail === "seeds" && (
        <g transform={`translate(${width / 2} ${height - 16})`} fill="var(--nest-seed)">
          <ellipse cx="-22" rx="10" ry="6" transform="rotate(12 -22 0)" />
          <ellipse rx="10" ry="6" transform="rotate(-24)" />
          <ellipse cx="22" rx="10" ry="6" transform="rotate(14 22 0)" />
          <ellipse cx="12" cy="-14" rx="10" ry="6" transform="rotate(-12 12 -14)" />
        </g>
      )}
      {detail === "trail" && (
        <path d={`M22 ${height / 2 - 8} c38 -4 ${width / 2} 38 ${width - 44} 14`}
          fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeDasharray="1 14" />
      )}
    </g>
  );
}

function Nest({ layout, orientation }: { layout: Layout; orientation: string }) {
  return (
    <svg className={`anthill anthill-${orientation}`} viewBox={layout.viewBox} preserveAspectRatio="none"
      aria-hidden="true" focusable="false">
      <g stroke="currentColor" strokeWidth="16" strokeLinejoin="round" fill="none">
        {layout.tunnels.map((path) => <path key={path} d={path} />)}
      </g>
      {layout.chambers.map((room) => <ChamberShape key={room.y} {...room} />)}
    </svg>
  );
}

export function AnthillBackground() {
  return (
    <>
      <Nest layout={landscape} orientation="landscape" />
      <Nest layout={portrait} orientation="portrait" />
    </>
  );
}
