"use client";

import { Canvas, type ThreeEvent, useLoader, useThree } from "@react-three/fiber";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Box3, Color, EdgesGeometry, Group, LineBasicMaterial, LineSegments, Material, Mesh, MeshBasicMaterial, type Object3D, type MeshStandardMaterial, OrthographicCamera, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import catalog from "./catalog.json";
import type { Mark, Selection } from "./types";

const NAVY = "#10264f";
const ASSETS = "/odontogram/" + catalog.version;
type Dentition = "permanent" | "primary";
type View = "front" | "upper" | "lower";
type Region = { mesh: Mesh; material: MeshStandardMaterial; tooth: string; surface: string; arch: string; baseColor: Color };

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
  const orbit = useRef<OrbitControls | null>(null);

  useEffect(() => {
    const controls = new OrbitControls(getSceneState().camera, gl.domElement);
    controls.enableDamping = false;
    controls.minZoom = 0.6;
    controls.maxZoom = 5;
    controls.addEventListener("change", () => invalidate());
    orbit.current = controls;
    return () => { orbit.current = null; controls.dispose(); };
  }, [getSceneState, gl, invalidate]);

  useEffect(() => () => ownedMaterials.forEach((material) => material.dispose()), [ownedMaterials]);

  const isolatedTooth = isolated ? activeTooth : null;
  useEffect(() => {
    const { camera } = getSceneState();
    const bounds = new Box3();
    const group = host.current;
    if (!group || !(camera instanceof OrthographicCamera)) return;
    model.updateMatrixWorld(true);
    for (const region of regions.values()) {
      const inRange = (view === "front" || region.arch === view) && (!isolated || region.tooth === isolatedTooth);
      if (inRange && (roots || region.surface !== "R")) bounds.union(new Box3().setFromObject(region.mesh));
    }
    if (bounds.isEmpty()) return;
    const center = bounds.getCenter(new Vector3());
    const diagonal = bounds.getSize(new Vector3()).length();
    camera.up.set(0, view === "front" ? 1 : 0, view === "upper" ? 1 : -1);
    camera.position.copy(center).add(view === "front" ? new Vector3(0, 0, diagonal * 2) : new Vector3(0, view === "upper" ? -diagonal * 2 : diagonal * 2, 0));
    camera.zoom = 1;
    const span = Math.max(diagonal * 0.65, diagonal * 0.57 / aspect);
    Object.assign(camera, { left: -span * aspect, right: span * aspect, top: span, bottom: -span, near: 0.01, far: diagonal * 12 });
    camera.lookAt(center);
    orbit.current?.target.copy(center);
    orbit.current?.update();
    camera.updateProjectionMatrix();
    invalidate();
  }, [view, isolated, isolatedTooth, roots, aspect, getSceneState, model, regions, invalidate]);

  useEffect(() => {
    for (const region of regions.values()) {
      const { mesh, material, tooth, surface, arch, baseColor } = region;
      mesh.visible = (surface !== "R" || roots) && (view === "front" || arch === view) && (!isolated || tooth === activeTooth);
      const mark = state[tooth + "/" + surface];
      material.color.copy(baseColor);
      if (mark?.finding) material.color.set("#c94647");
      else if (mark?.intervention) material.color.set("#26778e");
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
  return <section className="w-full min-w-0 max-w-full space-y-3" aria-label="Visor 3D">
    <div className="flex flex-wrap gap-2">
      {([["front", "Mordida completa"], ["upper", "Superior"], ["lower", "Inferior"]] as const).map(([value, label]) =>
        <button key={value} type="button" className="rounded-lg border border-border p-2 aria-pressed:bg-primary/15" aria-pressed={view === value && !isolated} onClick={() => { setIsolated(false); setView(value); }}>{label}</button>)}
      <button type="button" disabled={!props.activeTooth} aria-pressed={isolated} className="rounded-lg border border-border p-2 aria-pressed:bg-primary/15" onClick={() => { setView("front"); setIsolated(!isolated); }}>{isolated ? "Ver mordida" : "Aislar pieza"}</button>
      <label className="flex items-center gap-2"><input type="checkbox" checked={roots} onChange={(e) => setRoots(e.target.checked)} /> Raíces</label>
    </div>
    <div className="relative h-[clamp(240px,45dvh,560px)] w-full min-w-0 max-w-full overflow-hidden rounded-xl border border-border bg-[#a6aaae] dark:bg-[#6b7077] sm:h-[clamp(280px,52dvh,560px)]">
      <Suspense fallback={<p role="status" className="p-4">Cargando mordida…</p>}>
        <Canvas orthographic frameloop="demand" dpr={[1, 1.5]} fallback={<p className="p-4">3D no disponible. Puedes seguir trabajando en 2D.</p>}>
          <ambientLight intensity={1.8} />
          <directionalLight position={[2, 4, 5]} intensity={2.5} />
          <Scene {...props} roots={roots} view={view} isolated={isolated} />
        </Canvas>
      </Suspense>
    </div>
  </section>;
}
