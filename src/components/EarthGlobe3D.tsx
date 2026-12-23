import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import * as topojson from 'topojson-client';
import land50m from 'world-atlas/land-50m.json';
import { ChevronDown, ChevronUp, Compass, Globe2, RotateCw } from 'lucide-react';
import type {
  MapPalette,
  NzStation,
  OrbitalTrackPoint,
  SatelliteLiveState,
  SatelliteTle,
  ThemeMode,
} from '../types';
import { SAT_COLORS } from './NzOrbitalMap';

const EARTH_RADIUS = 1.0;
const _tmpVec = new THREE.Vector3();

function latLonToVec3(latDeg: number, lonDeg: number, radius: number, out = new THREE.Vector3()): THREE.Vector3 {
  const phi = ((90 - latDeg) * Math.PI) / 180;
  const theta = ((lonDeg + 180) * Math.PI) / 180;
  const x = -radius * Math.sin(phi) * Math.cos(theta);
  const z = radius * Math.sin(phi) * Math.sin(theta);
  const y = radius * Math.cos(phi);
  return out.set(x, y, z);
}

function buildEarthTexture(theme: ThemeMode, palette: MapPalette): THREE.CanvasTexture {
  const isNvg = palette === 'nightvision';
  const w = 2048;
  const h = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Ocean base gradient
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  if (isNvg) {
    grad.addColorStop(0, '#010702');
    grad.addColorStop(0.5, '#031506');
    grad.addColorStop(1, '#010702');
  } else if (theme === 'dark') {
    grad.addColorStop(0, '#07111F');
    grad.addColorStop(0.5, '#0B1D36');
    grad.addColorStop(1, '#07111F');
  } else {
    grad.addColorStop(0, '#BFD9EE');
    grad.addColorStop(0.5, '#D4E6F5');
    grad.addColorStop(1, '#BFD9EE');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle lat/lon graticule
  ctx.strokeStyle = isNvg
    ? 'rgba(74, 222, 128, 0.18)'
    : theme === 'dark'
      ? 'rgba(148,163,184,0.12)'
      : 'rgba(51,65,85,0.14)';
  ctx.lineWidth = 1;
  for (let lon = -180; lon <= 180; lon += 15) {
    const x = ((lon + 180) / 360) * w;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let lat = -75; lat <= 75; lat += 15) {
    const y = ((90 - lat) / 180) * h;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Exact world coastlines via world-atlas + topojson-client
  const geo = topojson.feature(
    land50m as unknown as Parameters<typeof topojson.feature>[0],
    (land50m as unknown as { objects: { land: Parameters<typeof topojson.feature>[1] } }).objects.land
  ) as unknown as { features?: Array<{ geometry: { type: string; coordinates: unknown } }>; geometry?: { type: string; coordinates: unknown } };

  const features = geo.features || (geo.geometry ? [{ geometry: geo.geometry }] : []);

  const drawRing = (ring: number[][]) => {
    if (!ring.length) return;
    ctx.beginPath();
    let prevLon: number | null = null;
    for (let i = 0; i < ring.length; i++) {
      const [lon, lat] = ring[i];
      const x = ((lon + 180) / 360) * w;
      const y = ((90 - lat) / 180) * h;
      if (i === 0 || (prevLon !== null && Math.abs(lon - prevLon) > 160)) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
      prevLon = lon;
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  };

  ctx.fillStyle = isNvg ? '#06220A' : theme === 'dark' ? '#1A2D46' : '#E8F0E8';
  ctx.strokeStyle = isNvg ? '#4ADE80' : theme === 'dark' ? '#4F7BA8' : '#64748B';
  ctx.lineWidth = isNvg ? 1.8 : 1.4;

  for (const feat of features) {
    const { type, coordinates } = feat.geometry;
    if (type === 'Polygon') {
      const rings = coordinates as number[][][];
      rings.forEach(drawRing);
    } else if (type === 'MultiPolygon') {
      const polys = coordinates as number[][][][];
      polys.forEach((rings) => rings.forEach(drawRing));
    }
  }

  // Highlight New Zealand sector subtly
  const nzX = ((173 + 180) / 360) * w;
  const nzY = ((90 - -41.5) / 180) * h;
  const nzGlow = ctx.createRadialGradient(nzX, nzY, 2, nzX, nzY, 55);
  nzGlow.addColorStop(0, isNvg ? 'rgba(57, 255, 20, 0.35)' : 'rgba(56, 189, 248, 0.32)');
  nzGlow.addColorStop(1, isNvg ? 'rgba(57, 255, 20, 0)' : 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = nzGlow;
  ctx.beginPath();
  ctx.arc(nzX, nzY, 55, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

// Composite 3-part satellite model (bus chassis + solar wing panels + antenna dish)
function createSatelliteMesh(colorHex: string): THREE.Group {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    metalness: 0.72,
    roughness: 0.25,
    emissive: colorHex,
    emissiveIntensity: 0.35,
  });
  const panelMat = new THREE.MeshStandardMaterial({
    color: '#1E3A8A',
    metalness: 0.45,
    roughness: 0.55,
  });
  const dishMat = new THREE.MeshStandardMaterial({
    color: '#F1F5F9',
    metalness: 0.8,
    roughness: 0.22,
  });

  // 1. Primary bus
  const bus = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.018, 0.022), bodyMat);
  group.add(bus);

  // 2. Solar wing panels
  const leftWing = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.004, 0.016), panelMat);
  leftWing.position.set(-0.036, 0, 0);
  const rightWing = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.004, 0.016), panelMat);
  rightWing.position.set(0.036, 0, 0);
  group.add(leftWing, rightWing);

  // 3. Nadir comms dish
  const dish = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.003, 0.009, 12), dishMat);
  dish.position.set(0, -0.014, 0);
  group.add(dish);

  // Selection ring indicator
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.045, 0.056, 24),
    new THREE.MeshBasicMaterial({
      color: colorHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
    })
  );
  ring.name = 'selectionRing';
  ring.visible = false;
  group.add(ring);

  return group;
}

export function EarthGlobe3D({
  satellites,
  liveStates,
  groundTracks,
  selectedId,
  onSelect,
  station,
  theme,
  palette = 'standard',
}: {
  satellites: SatelliteTle[];
  liveStates: Record<string, SatelliteLiveState>;
  groundTracks: Record<string, OrbitalTrackPoint[][]>;
  selectedId: string;
  onSelect: (id: string) => void;
  station: NzStation;
  theme: ThemeMode;
  palette?: MapPalette;
}) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [autoRotate, setAutoRotate] = useState(false);
  const [dockOpen, setDockOpen] = useState(true);

  // Mutable refs so React state updates never recreate WebGLRenderer
  const dataRef = useRef({ satellites, liveStates, groundTracks, selectedId, station, autoRotate, palette });
  const onSelectRef = useRef(onSelect);
  const presetTargetRef = useRef<THREE.Vector3 | null>(null);
  const requestRenderRef = useRef<() => void>(() => {});
  const earthMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const atmoMatRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);

  useEffect(() => {
    dataRef.current = { satellites, liveStates, groundTracks, selectedId, station, autoRotate, palette };
    onSelectRef.current = onSelect;
    requestRenderRef.current();
  }, [satellites, liveStates, groundTracks, selectedId, station, autoRotate, palette, onSelect]);

  // Swap procedural globe texture when switching light / dark / night-vision palette
  useEffect(() => {
    if (!earthMatRef.current || !sceneRef.current) return;
    const oldTex = earthMatRef.current.map;
    const newTex = buildEarthTexture(theme, palette);
    earthMatRef.current.map = newTex;
    earthMatRef.current.needsUpdate = true;
    oldTex?.dispose();
    const isNvg = palette === 'nightvision';
    sceneRef.current.background = new THREE.Color(isNvg ? '#010802' : theme === 'dark' ? '#05080F' : '#DCE9F6');
    if (atmoMatRef.current) {
      atmoMatRef.current.color.set(isNvg ? '#39FF14' : '#38BDF8');
    }
    requestRenderRef.current();
  }, [theme, palette]);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const isSoftwareGl = (() => {
      try {
        const gl = document.createElement('canvas').getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    const width = mount.clientWidth || 720;
    const height = mount.clientHeight || 460;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(palette === 'nightvision' ? '#010802' : theme === 'dark' ? '#05080F' : '#DCE9F6');
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 60);
    // Start centered cleanly on New Zealand!
    latLonToVec3(-38, 173, 2.7, camera.position);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    mount.appendChild(renderer.domElement);

    // Studio environment reflection for metallic satellites
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Balanced warm/cool lighting rig
    const hemi = new THREE.HemisphereLight('#BFDBFE', '#0F172A', 1.15);
    const sunLight = new THREE.DirectionalLight('#FFF7ED', 1.6);
    sunLight.position.set(5, 2.5, 4);
    const rimLight = new THREE.DirectionalLight('#38BDF8', 0.65);
    rimLight.position.set(-4, -2, -5);
    scene.add(hemi, sunLight, rimLight);

    // Starfield (Points)
    const starCount = 450;
    const starPositions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const r = 12 + Math.random() * 14;
      const u = Math.random();
      const v = Math.random();
      const theta = 2 * Math.PI * u;
      const phi = Math.acos(2 * v - 1);
      starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPositions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      starPositions[i * 3 + 2] = r * Math.cos(phi);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    const starMat = new THREE.PointsMaterial({ color: '#CBD5E1', size: 0.06, transparent: true, opacity: 0.7 });
    scene.add(new THREE.Points(starGeo, starMat));

    // Earth sphere
    const earthTex = buildEarthTexture(theme, palette);
    earthTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const earthGeo = new THREE.SphereGeometry(EARTH_RADIUS, 64, 48);
    const earthMat = new THREE.MeshStandardMaterial({
      map: earthTex,
      roughness: 0.82,
      metalness: 0.08,
    });
    earthMatRef.current = earthMat;
    scene.add(new THREE.Mesh(earthGeo, earthMat));

    // Subtle atmosphere halo
    const atmoGeo = new THREE.SphereGeometry(EARTH_RADIUS * 1.045, 48, 32);
    const atmoMat = new THREE.MeshBasicMaterial({
      color: palette === 'nightvision' ? '#39FF14' : '#38BDF8',
      side: THREE.BackSide,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
    });
    atmoMatRef.current = atmoMat;
    scene.add(new THREE.Mesh(atmoGeo, atmoMat));

    // Ground Station Marker
    const stationGroup = new THREE.Group();
    const stationDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.018, 16, 16),
      new THREE.MeshBasicMaterial({ color: '#F8FAFC' })
    );
    const stationHalo = new THREE.Mesh(
      new THREE.RingGeometry(0.025, 0.036, 24),
      new THREE.MeshBasicMaterial({ color: '#38BDF8', side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    stationGroup.add(stationDot, stationHalo);
    scene.add(stationGroup);

    // Sightline beam
    const beamGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    const beamMat = new THREE.LineBasicMaterial({ color: '#38BDF8', transparent: true, opacity: 0.9 });
    const beamLine = new THREE.Line(beamGeo, beamMat);
    beamLine.visible = false;
    scene.add(beamLine);

    // Dynamic satellite meshes & orbital tracks cache
    const satMeshes = new Map<string, THREE.Group>();
    const trackLines = new Map<string, THREE.Group>();

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 1.45;
    controls.maxDistance = 6.5;
    controls.enablePan = false;
    controls.addEventListener('start', () => {
      presetTargetRef.current = null;
    });

    // Raycasting click to select satellite
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const onPointerDown = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const targets = Array.from(satMeshes.values());
      const hits = raycaster.intersectObjects(targets, true);
      if (hits.length > 0) {
        let obj: THREE.Object3D | null = hits[0].object;
        while (obj && !obj.userData.satId) obj = obj.parent;
        if (obj?.userData.satId) {
          onSelectRef.current(obj.userData.satId as string);
        }
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);

    // Render-on-demand + software WebGL pacing
    let frameId = 0;
    let disposed = false;
    let renderBusy = false;
    let renderDirty = false;
    let lastTrackKey = '';
    const clock = new THREE.Clock();

    function syncSceneFromRefs() {
      const { satellites: sats, liveStates: states, groundTracks: tracks, selectedId: selId, station: st } =
        dataRef.current;

      // Ground station position & orientation
      latLonToVec3(st.lat, st.lon, EARTH_RADIUS * 1.008, stationGroup.position);
      stationGroup.lookAt(0, 0, 0);

      // Update satellites
      const activeIds = new Set(sats.map((s) => s.id));
      for (const [id, mesh] of satMeshes.entries()) {
        if (!activeIds.has(id)) {
          scene.remove(mesh);
          satMeshes.delete(id);
        }
      }
      for (const [id, grp] of trackLines.entries()) {
        if (!activeIds.has(id)) {
          scene.remove(grp);
          trackLines.delete(id);
        }
      }

      const nextTrackKey = `${selId}|${sats.map((s) => s.id).join(',')}|${Object.values(tracks)
        .map((segs) => segs.length)
        .join(',')}`;

      for (const sat of sats) {
        const state = states[sat.id];
        const color = SAT_COLORS[sat.id] || (sat.group === 'noaa' ? '#10B981' : '#38BDF8');
        let mesh = satMeshes.get(sat.id);
        if (!mesh) {
          mesh = createSatelliteMesh(color);
          mesh.userData.satId = sat.id;
          scene.add(mesh);
          satMeshes.set(sat.id, mesh);
        }
        if (state?.valid) {
          // Scale LEO altitude visually so orbits stand clearly off Earth surface
          const r = EARTH_RADIUS + Math.min(0.9, Math.max(0.08, (state.altKm / 6371) * 1.45));
          latLonToVec3(state.lat, state.lon, r, mesh.position);
          mesh.lookAt(0, 0, 0);
          mesh.visible = true;
          const ring = mesh.getObjectByName('selectionRing');
          if (ring) {
            ring.visible = sat.id === selId;
            ring.lookAt(camera.position);
          }
        } else {
          mesh.visible = false;
        }
      }

      // Sightline beam to selected satellite when above horizon
      const selState = states[selId];
      const selMesh = satMeshes.get(selId);
      if (selState?.valid && selState.isVisible && selMesh?.visible) {
        const pos = beamGeo.attributes.position as THREE.BufferAttribute;
        pos.setXYZ(0, stationGroup.position.x, stationGroup.position.y, stationGroup.position.z);
        pos.setXYZ(1, selMesh.position.x, selMesh.position.y, selMesh.position.z);
        pos.needsUpdate = true;
        beamMat.color.set(SAT_COLORS[selId] || '#38BDF8');
        beamLine.visible = true;
      } else {
        beamLine.visible = false;
      }

      // Rebuild track curves only when selection or track set changes
      if (nextTrackKey !== lastTrackKey) {
        lastTrackKey = nextTrackKey;
        for (const sat of sats) {
          const oldGrp = trackLines.get(sat.id);
          if (oldGrp) {
            oldGrp.traverse((c) => {
              if (c instanceof THREE.Line) {
                c.geometry.dispose();
                (c.material as THREE.Material).dispose();
              }
            });
            scene.remove(oldGrp);
          }
          const grp = new THREE.Group();
          const segs = tracks[sat.id] || [];
          const state = states[sat.id];
          const r = EARTH_RADIUS + (state?.valid ? Math.min(0.9, Math.max(0.08, (state.altKm / 6371) * 1.45)) : 0.14);
          const color = SAT_COLORS[sat.id] || '#38BDF8';
          const isSel = sat.id === selId;
          for (const seg of segs) {
            if (seg.length < 2) continue;
            const pts: THREE.Vector3[] = seg.map((pt) => latLonToVec3(pt.lat, pt.lon, r));
            const geo = new THREE.BufferGeometry().setFromPoints(pts);
            const mat = new THREE.LineBasicMaterial({
              color,
              transparent: true,
              opacity: isSel ? 0.9 : 0.28,
            });
            grp.add(new THREE.Line(geo, mat));
          }
          scene.add(grp);
          trackLines.set(sat.id, grp);
        }
      }
    }

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function requestRender() {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        const delta = Math.min(0.05, clock.getDelta());

        if (presetTargetRef.current) {
          camera.position.lerp(presetTargetRef.current, 1 - Math.exp(-5 * delta));
          if (camera.position.distanceTo(presetTargetRef.current) < 0.02) {
            camera.position.copy(presetTargetRef.current);
            presetTargetRef.current = null;
          } else {
            renderDirty = true;
          }
        }

        controls.autoRotate = !isSoftwareGl && dataRef.current.autoRotate;
        controls.autoRotateSpeed = 0.7;
        if (controls.autoRotate) renderDirty = true;

        controls.update();
        syncSceneFromRefs();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty && !disposed) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    requestRenderRef.current = requestRender;
    controls.addEventListener('change', requestRender);
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    requestRender();

    const resizeObserver = new ResizeObserver(() => {
      if (!mount || disposed) return;
      const w = mount.clientWidth || 720;
      const h = mount.clientHeight || 460;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    resizeObserver.observe(mount);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      earthGeo.dispose();
      earthMat.dispose();
      earthTex.dispose();
      atmoGeo.dispose();
      atmoMat.dispose();
      starGeo.dispose();
      starMat.dispose();
      beamGeo.dispose();
      beamMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const focusPreset = (lat: number, lon: number, dist: number) => {
    latLonToVec3(lat, lon, dist, _tmpVec);
    presetTargetRef.current = _tmpVec.clone();
    setAutoRotate(false);
    requestRenderRef.current();
  };

  return (
    <div className="relative h-[440px] w-full overflow-hidden rounded-xl border border-slate-200 bg-[#05080F] dark:border-slate-800/90">
      {/* Isolated WebGL mount container */}
      <div ref={mountRef} className="h-full w-full" />

      {/* Minimal top-left static spec label (solid surface, no backdrop-blur over WebGL) */}
      <div className="pointer-events-none absolute left-3 top-3 rounded-lg border border-slate-700/70 bg-slate-950/85 px-2.5 py-1.5 text-[11px] font-mono text-slate-200">
        3D Orbital Globe · {satellites.length} tracked · Click satellite to inspect
      </div>

      {/* Collapsible unified bottom control dock (no backdrop-blur over WebGL) */}
      <div className="absolute bottom-3 left-1/2 flex w-[min(94%,620px)] -translate-x-1/2 flex-col items-center">
        <button
          type="button"
          onClick={() => setDockOpen((v) => !v)}
          className="mb-1 flex items-center gap-1 rounded-t-md border border-slate-700/70 bg-slate-950/90 px-2.5 py-0.5 text-[10px] font-medium text-slate-300 hover:text-white"
        >
          {dockOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronUp className="h-3 w-3" />}
          {dockOpen ? 'Hide Controls' : 'Show Controls'}
        </button>

        {dockOpen && (
          <div className="flex flex-wrap items-center justify-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-950/92 px-3 py-2 text-xs">
            <button
              type="button"
              onClick={() => focusPreset(station.lat, station.lon, 2.35)}
              className="flex items-center gap-1 rounded-md border border-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-sky-500/60 hover:text-sky-300 whitespace-nowrap"
            >
              <Compass className="h-3 w-3" />
              Focus {station.name}
            </button>
            <button
              type="button"
              onClick={() => focusPreset(-32, 165, 3.3)}
              className="flex items-center gap-1 rounded-md border border-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-sky-500/60 hover:text-sky-300 whitespace-nowrap"
            >
              <Globe2 className="h-3 w-3" />
              South Pacific
            </button>
            <button
              type="button"
              onClick={() => focusPreset(-15, 160, 4.6)}
              className="rounded-md border border-slate-700 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-sky-500/60 hover:text-sky-300 whitespace-nowrap"
            >
              Full Earth
            </button>
            <button
              type="button"
              onClick={() => setAutoRotate((v) => !v)}
              className={`flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                autoRotate
                  ? 'border-sky-500 bg-sky-500/20 text-sky-300'
                  : 'border-slate-700 text-slate-300 hover:text-white'
              }`}
            >
              <RotateCw className="h-3 w-3" />
              Spin
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
