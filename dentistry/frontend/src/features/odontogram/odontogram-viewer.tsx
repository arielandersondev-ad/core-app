"use client";

import { Skeleton } from "@app/ui/skeleton";
import { Canvas, type ThreeEvent, useLoader, useThree } from "@react-three/fiber";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Box3, Color, EdgesGeometry, Group, LineBasicMaterial, LineSegments, Material, Mesh, MeshBasicMaterial, type Object3D, type MeshStandardMaterial, OrthographicCamera, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import catalog from "./catalog.json";
import type { Mark, Selection } from "./types";

const FINDING = new Color("#38bdf8");
const PROCEDURE = new Color("#374151");
const NAVY = "#10264f";
const ASSETS = "/odontogram/" + catalog.version;
const viewControl = "grid size-11 place-items-center rounded-lg border border-border aria-pressed:border-primary aria-pressed:bg-primary/15 disabled:opacity-50";
const upperArch = "M3 10a9 7 0 0 1 18 0v1H3v-1Zm4-4v5m5-8v8m5-5v5";
type Dentition = "permanent" | "primary";
type View = "front" | "upper" | "lower";
type Region = { mesh: Mesh; material: MeshStandardMaterial; tooth: string; surface: string; arch: string; baseColor: Color };

function bindIsolatedRotation(controls: OrbitControls, element: HTMLElement, signal: AbortSignal) {
  // Keep OrbitControls' wheel and pinch zoom. Route rotation through one axis at a time.
  controls.enableRotate = false;
  controls.enablePan = false;
  const pointers = new Set<number>();
  let drag: { id: number; x: number; y: number; axis: "horizontal" | "vertical" | null } | null = null;
  let moved = false;

  element.addEventListener("pointerdown", (event) => {
    pointers.add(event.pointerId);
    moved = pointers.size > 1;
    drag = null;
    if (pointers.size !== 1 || (event.button !== 0 && event.button !== 2)) return;
    drag = {
      id: event.pointerId, x: event.clientX, y: event.clientY,
      axis: event.pointerType === "touch" ? null : event.button === 0 ? "horizontal" : "vertical",
    };
  }, { signal });
  element.addEventListener("pointermove", (event) => {
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!moved && Math.hypot(dx, dy) < 5) return;
    moved = true;
    if (!drag.axis) {
      drag.axis = Math.abs(dx) >= Math.abs(dy) ? "horizontal" : "vertical";
    }
    drag.x = event.clientX;
    drag.y = event.clientY;
    const radiansPerPixel = 2 * Math.PI / Math.max(element.clientHeight, 1);
    if (drag.axis === "horizontal") controls.rotateLeft(dx * radiansPerPixel);
    else controls.rotateUp(dy * radiansPerPixel);
  }, { signal });

  function endDrag(event: PointerEvent) {
    pointers.delete(event.pointerId);
    if (drag?.id === event.pointerId) drag = null;
  }
  element.addEventListener("pointerup", endDrag, { signal });
  element.addEventListener("pointercancel", endDrag, { signal });
  element.addEventListener("lostpointercapture", endDrag, { signal });
  element.addEventListener("click", (event) => {
    if (moved && event.detail > 0) event.stopPropagation();
  }, { signal, capture: true });
}

function regionFor(mesh: Mesh): Region | null {
  const material = mesh.material as MeshStandardMaterial;
  const surface = material.userData.region;
  for (let node: Object3D | null = mesh; node; node = node.parent) {
    const tooth = node.userData.fdi;
    if (typeof tooth === "string" && ["crown", "roots"].includes(node.userData.part)) {
      if (surface !== undefined && material.userData.fdi === tooth) {
        return { mesh, material, tooth, surface, arch: node.userData.arch, baseColor: material.color.clone() };
      }
    }
  }
  return null;
}

type ViewerProps = {
  dentition: Dentition;
  selection: Selection | null;
  activeTooth: string | null;
  state: Record<string, Mark>;
  onSelect: (selection: Selection) => void;
};

function Scene({ dentition, selection, activeTooth, state, onSelect, roots, isolated, view }: ViewerProps & {
  roots: boolean; isolated: boolean; view: View;
}) {
  const { scene } = useLoader(GLTFLoader, ASSETS + "/" + catalog.assets[dentition].lite);
  const { model, regions, ownedMaterials } = useMemo(() => {
    const model = scene.clone(true);
    const regions = new Map<Mesh, Region>();
    const ownedMaterials: Material[] = [];
    model.traverse((object) => {
      if (!(object instanceof Mesh) || Array.isArray(object.material)) return;
      object.material = object.material.clone();
      ownedMaterials.push(object.material);
      const region = regionFor(object);
      if (region) regions.set(object, region);
    });
    return { model, regions, ownedMaterials };
  }, [scene]);
  const host = useRef<Group>(null);
  const invalidate = useThree((s) => s.invalidate);
  const getSceneState = useThree((s) => s.get);
  const gl = useThree((s) => s.gl);
  const aspect = useThree((s) => s.size.width / Math.max(1, s.size.height));

  useEffect(() => () => ownedMaterials.forEach((material) => material.dispose()), [ownedMaterials]);

  const isolatedTooth = isolated ? activeTooth : null;
  useEffect(() => {
    const { camera } = getSceneState();
    const bounds = new Box3();
    const crownBounds = new Box3();
    const rootBounds = new Box3();
    const group = host.current;
    if (!group || !(camera instanceof OrthographicCamera)) return;
    model.updateMatrixWorld(true);
    for (const region of regions.values()) {
      const inRange = (view === "front" || region.arch === view) && (!isolated || region.tooth === isolatedTooth);
      if (!inRange) continue;
      const regionBounds = new Box3().setFromObject(region.mesh);
      if (roots || region.surface !== "R") bounds.union(regionBounds);
      if (isolated) (region.surface === "R" ? rootBounds : crownBounds).union(regionBounds);
    }
    if (bounds.isEmpty()) return;
    const center = bounds.getCenter(new Vector3());
    const diagonal = bounds.getSize(new Vector3()).length();
    camera.up.set(0, view === "front" ? 1 : 0, view === "upper" ? 1 : -1);
    const direction = view === "front" ? new Vector3(0, 0, 1) : new Vector3(0, view === "upper" ? -1 : 1, 0);
    if (isolated && !crownBounds.isEmpty() && !rootBounds.isEmpty()) {
      const crown = crownBounds.getCenter(new Vector3());
      const axis = crown.clone().sub(rootBounds.getCenter(new Vector3())).normalize();
      if (axis.lengthSq() > 0) {
        camera.up.copy(axis);
        // Project the framing center onto the root–crown axis to keep it fixed while turning.
        center.sub(crown).projectOnVector(axis).add(crown);
        if (Math.abs(direction.dot(axis)) > 0.99) direction.set(1, 0, 0);
        direction.projectOnPlane(axis).normalize();
      }
    }
    camera.position.copy(center).addScaledVector(direction, diagonal * 2);
    camera.zoom = 1;
    const span = Math.max(diagonal * 0.65, diagonal * 0.57 / aspect);
    Object.assign(camera, { left: -span * aspect, right: span * aspect, top: span, bottom: -span, near: 0.01, far: diagonal * 12 });
    camera.lookAt(center);
    camera.updateProjectionMatrix();

    // OrbitControls reads camera.up at construction, so each view gets its own axis.
    const controls = new OrbitControls(camera, gl.domElement);
    controls.target.copy(center);
    controls.minZoom = 0.6;
    controls.maxZoom = 5;
    const listeners = new AbortController();
    if (isolated) bindIsolatedRotation(controls, gl.domElement, listeners.signal);
    controls.addEventListener("change", () => invalidate());
    controls.update();
    invalidate();
    return () => { listeners.abort(); controls.dispose(); };
  }, [view, isolated, isolatedTooth, roots, aspect, getSceneState, model, regions, gl, invalidate]);

  useEffect(() => {
    for (const region of regions.values()) {
      const { mesh, material, tooth, surface, arch, baseColor } = region;
      mesh.visible = (surface !== "R" || roots) && (view === "front" || arch === view) && (!isolated || tooth === activeTooth);
      const mark = state[tooth + "/" + surface];
      material.color.copy(baseColor);
      if (mark?.finding) material.color.lerp(FINDING, 0.45);
      if (mark?.intervention) material.color.lerp(PROCEDURE, 0.5);
    }
    invalidate();
  }, [regions, state, roots, view, isolated, activeTooth, invalidate]);

  useEffect(() => {
    const region = [...regions.values()].find(({ tooth, surface }) => tooth === selection?.tooth && surface === selection?.surface);
    if (!region) return;
    const fillMaterial = new MeshBasicMaterial({
      color: NAVY, opacity: 0.2, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    });
    const edgeGeometry = new EdgesGeometry(region.mesh.geometry, 180);
    const edgeMaterial = new LineBasicMaterial({ color: NAVY });
    const fill = new Mesh(region.mesh.geometry, fillMaterial);
    const edges = new LineSegments(edgeGeometry, edgeMaterial);
    fill.raycast = () => undefined;
    edges.raycast = () => undefined;
    fill.renderOrder = 1;
    edges.renderOrder = 2;
    fill.add(edges);
    region.mesh.add(fill);
    invalidate();
    return () => {
      region.mesh.remove(fill);
      edgeGeometry.dispose();
      edgeMaterial.dispose();
      fillMaterial.dispose();
    };
  }, [regions, selection, invalidate]);

  function pick(event: ThreeEvent<MouseEvent>) {
    const region = regions.get(event.object as Mesh);
    if (region?.mesh.visible && region.surface !== "R" && event.delta < 5) {
      event.stopPropagation();
      onSelect({ tooth: region.tooth, surface: region.surface });
    }
  }

  return <group ref={host} onClick={pick}><primitive object={model} dispose={null} /></group>;
}

export default function OdontogramViewer(props: ViewerProps) {
  const [view, setView] = useState<View>("front");
  const [roots, setRoots] = useState(true);
  const [isolated, setIsolated] = useState(false);
  const isIsolated = isolated && !!props.activeTooth;
  return <section className="w-full min-w-0 max-w-full space-y-3" aria-label="Visor 3D">
    <div className="flex flex-wrap gap-2">
      {([["front", "Mordida completa"], ["upper", "Superior"], ["lower", "Inferior"]] as const).map(([value, label]) =>
        <button key={value} type="button" className={viewControl} aria-label={label} title={label}
          aria-pressed={view === value && !isIsolated} onClick={() => { setIsolated(false); setView(value); }}>
          <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
            {value !== "lower" && <path d={upperArch} />}
            {value !== "upper" && <path d={upperArch} transform="translate(0 24) scale(1 -1)" />}
          </svg>
        </button>)}
      <button type="button" disabled={!props.activeTooth} aria-pressed={isIsolated} className={viewControl}
        aria-label={isIsolated ? "Ver mordida" : "Aislar pieza"} title={isIsolated ? "Ver mordida" : "Aislar pieza"}
        onClick={() => { setView("front"); setIsolated(!isIsolated); }}>
        <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
          <path d="M12 5C9 5 9 3 6 4c-4 1-3 6-2 8l2 7c.5 2 2 2 2.5 0l2-5a1.6 1.6 0 0 1 3 0l2 5c.5 2 2 2 2.5 0l2-7c1-2 2-7-2-8-3-1-3 1-6 1Z" />
        </svg>
      </button>
      <button type="button" className={viewControl} aria-label="Raíces" title="Mostrar u ocultar raíces" aria-pressed={roots}
        onClick={() => setRoots((visible) => !visible)}>
        <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 6c1 3 1.2 8 3 13 .4 1.2 1.7 1 1.8-.3l.7-7a1.5 1.5 0 0 1 3 0l.7 7c.1 1.3 1.4 1.5 1.8.3 1.8-5 2-10 3-13M4 6h16" />
        </svg>
      </button>
    </div>
    {isIsolated && <p className="text-xs text-muted">
      <span className="pointer-coarse:hidden">Arrastra con el botón izquierdo para girar y con el derecho para inclinar.</span>
      <span className="hidden pointer-coarse:inline">Desliza a los lados para girar o arriba y abajo para inclinar. Pellizca para acercar o alejar.</span>
    </p>}
    <div className="relative h-[clamp(240px,45dvh,560px)] w-full min-w-0 max-w-full overflow-hidden rounded-xl border border-border bg-slate-500/25 dark:bg-transparent sm:h-[clamp(280px,52dvh,560px)]">
      <Suspense fallback={<Skeleton layout="odontogram" message="Cargando mordida…" />}>
        <Canvas orthographic frameloop="demand" dpr={[1, 1.5]} fallback={<p className="p-4">3D no disponible. Puedes seguir trabajando en 2D.</p>}>
          <ambientLight intensity={1.8} />
          <directionalLight position={[2, 4, 5]} intensity={2.5} />
          <Scene {...props} roots={roots} view={view} isolated={isIsolated} />
        </Canvas>
      </Suspense>
    </div>
  </section>;
}
