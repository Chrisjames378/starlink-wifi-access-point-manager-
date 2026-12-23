import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  ChevronDown,
  ChevronUp,
  CloudRain,
  Layers,
  Pause,
  Play,
  Radio,
  RotateCcw,
} from 'lucide-react';
import type { NzStation, ThemeMode } from '../types';

interface Orbital4DViewerProps {
  station?: NzStation;
  satelliteName?: string;
  elevationDeg?: number;
  rangeKm?: number;
  rainFadeDb?: number;
  theme?: ThemeMode;
  heightClass?: string;
}

type CameraPreset = 'orbit' | 'dish' | 'top';

const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _vecTarget = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();

const CAMERA_PRESETS: Record<CameraPreset, { pos: [number, number, number]; target: [number, number, number] }> = {
  orbit: { pos: [14.5, 9.5, 16.5], target: [0, 3.2, 0] },
  dish: { pos: [4.2, 2.7, 4.6], target: [0, 1.35, 0] },
  top: { pos: [0.1, 21.5, 3.5], target: [0, 1.5, 0] },
};

function computeSpacetimePoint(tMinutes: number, out: THREE.Vector3): THREE.Vector3 {
  // Smooth 4D arc spanning T-30m .. T+60m over the Pukekohe dish horizon
  const phase = (tMinutes + 12) * 0.044;
  const x = Math.sin(phase) * 10.5;
  const z = Math.cos(phase * 0.72) * 6.8 - 1.2;
  const elevationFactor = Math.max(0.18, Math.cos(phase * 0.85));
  const y = 4.6 + elevationFactor * 5.8 + Math.sin(phase * 1.6) * 0.55;
  return out.set(x, y, z);
}

function createCoordinateGridTexture(isDark: boolean, maxAniso: number): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = isDark ? '#0b1220' : '#e6edf5';
    ctx.fillRect(0, 0, size, size);

    // Subtle concentric range rings
    const cx = size / 2;
    const cy = size / 2;
    ctx.strokeStyle = isDark ? 'rgba(56,189,248,0.16)' : 'rgba(14,116,144,0.18)';
    ctx.lineWidth = 2;
    [130, 250, 370, 480].forEach((r) => {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    });

    // Cartesian coordinate grid
    ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.10)' : 'rgba(71,85,105,0.12)';
    ctx.lineWidth = 1;
    const step = 64;
    for (let i = 0; i <= size; i += step) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(size, i);
      ctx.stroke();
    }

    // Cardinal ticks
    ctx.fillStyle = isDark ? 'rgba(148,163,184,0.45)' : 'rgba(51,65,85,0.55)';
    ctx.font = '600 22px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('N', cx, 36);
    ctx.fillText('S', cx, size - 18);
    ctx.fillText('W', 26, cy + 8);
    ctx.fillText('E', size - 26, cy + 8);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, Math.max(1, maxAniso));
  tex.needsUpdate = true;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 12, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(0,0,0,0.55)');
    grad.addColorStop(0.55, 'rgba(0,0,0,0.22)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildPhasedArrayDishGroup(isDark: boolean): { group: THREE.Group; dishHead: THREE.Group } {
  const group = new THREE.Group();

  const concreteMat = new THREE.MeshStandardMaterial({
    color: isDark ? 0x334155 : 0x94a3b8,
    roughness: 0.92,
    metalness: 0.04,
  });
  const alloyMat = new THREE.MeshStandardMaterial({
    color: isDark ? 0xb8c4d4 : 0x64748b,
    roughness: 0.28,
    metalness: 0.86,
  });
  const darkAnodizedMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.48,
    metalness: 0.72,
  });
  const compositeMat = new THREE.MeshPhysicalMaterial({
    color: isDark ? 0xe2e8f0 : 0xf8fafc,
    roughness: 0.36,
    metalness: 0.06,
    clearcoat: 0.45,
  });
  const copperTrimMat = new THREE.MeshStandardMaterial({
    color: 0xd97706,
    roughness: 0.22,
    metalness: 0.9,
  });

  // 1. Concrete foundation pad flush at y=0
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.72, 0.22, 8), concreteMat);
  pad.position.y = 0.11;
  pad.receiveShadow = true;
  pad.castShadow = true;
  group.add(pad);

  // 2. Central PoE weatherproof housing box
  const poeBox = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.32, 0.42), darkAnodizedMat);
  poeBox.position.set(0.58, 0.38, 0.25);
  poeBox.castShadow = true;
  poeBox.receiveShadow = true;
  group.add(poeBox);

  // 3. Tripod legs (3 distinct angled aluminum struts)
  const legGeo = new THREE.CylinderGeometry(0.055, 0.07, 1.38, 12);
  for (let i = 0; i < 3; i++) {
    const angle = (i * Math.PI * 2) / 3 + Math.PI / 6;
    const leg = new THREE.Mesh(legGeo, alloyMat);
    leg.position.set(Math.cos(angle) * 0.48, 0.68, Math.sin(angle) * 0.48);
    leg.rotation.z = Math.cos(angle) * 0.56;
    leg.rotation.x = -Math.sin(angle) * 0.56;
    leg.castShadow = true;
    group.add(leg);

    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.08, 10), darkAnodizedMat);
    foot.position.set(Math.cos(angle) * 0.85, 0.26, Math.sin(angle) * 0.85);
    group.add(foot);
  }

  // 4. Vertical mast column
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 1.25, 18), alloyMat);
  mast.position.y = 0.84;
  mast.castShadow = true;
  group.add(mast);

  // 5. Motorized collar & yoke base
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.18, 0.22, 16), darkAnodizedMat);
  collar.position.y = 1.48;
  collar.castShadow = true;
  group.add(collar);

  // 6. Articulated dish head group
  const dishHead = new THREE.Group();
  dishHead.position.y = 1.62;

  const yokeLeft = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.38, 0.16), alloyMat);
  yokeLeft.position.set(-0.22, 0.14, 0);
  dishHead.add(yokeLeft);

  const yokeRight = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.38, 0.16), alloyMat);
  yokeRight.position.set(0.22, 0.14, 0);
  dishHead.add(yokeRight);

  // Beveled rectangular phased-array dish body
  const shape = new THREE.Shape();
  const w = 0.78;
  const h = 0.56;
  const r = 0.08;
  shape.moveTo(-w + r, -h);
  shape.lineTo(w - r, -h);
  shape.quadraticCurveTo(w, -h, w, -h + r);
  shape.lineTo(w, h - r);
  shape.quadraticCurveTo(w, h, w - r, h);
  shape.lineTo(-w + r, h);
  shape.quadraticCurveTo(-w, h, -w, h - r);
  shape.lineTo(-w, -h + r);
  shape.quadraticCurveTo(-w, -h, -w + r, -h);

  const dishGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.08,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.025,
    bevelSegments: 2,
  });
  dishGeo.center();
  const dishPlate = new THREE.Mesh(dishGeo, compositeMat);
  dishPlate.rotation.x = -Math.PI / 2;
  dishPlate.position.y = 0.28;
  dishPlate.castShadow = true;
  dishPlate.receiveShadow = true;
  dishHead.add(dishPlate);

  // Inner copper RF rim accent
  const rim = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.02, 0.98), copperTrimMat);
  rim.position.y = 0.335;
  dishHead.add(rim);

  // Top translucent radome face inset
  const radome = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.015, 0.9), compositeMat);
  radome.position.y = 0.348;
  dishHead.add(radome);

  // Small heatsink fin underneath
  const sink = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.09, 0.44), darkAnodizedMat);
  sink.position.y = 0.18;
  dishHead.add(sink);

  group.add(dishHead);
  return { group, dishHead };
}

function buildSatelliteGroup(): THREE.Group {
  const sat = new THREE.Group();

  const busMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.24,
    metalness: 0.88,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.52,
    metalness: 0.5,
  });
  const solarMat = new THREE.MeshPhysicalMaterial({
    color: 0x0ea5e9,
    emissive: 0x0369a1,
    emissiveIntensity: 0.25,
    roughness: 0.18,
    metalness: 0.65,
    clearcoat: 0.85,
  });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x38bdf8,
    emissiveIntensity: 0.95,
    roughness: 0.2,
    metalness: 0.1,
  });

  // Main chassis bus
  const bus = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.36, 0.62), busMat);
  bus.castShadow = true;
  sat.add(bus);

  // Thermal radiator cap
  const cap = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.08, 0.46), trimMat);
  cap.position.y = 0.22;
  sat.add(cap);

  // Dual solar wing arrays with boom struts
  const boomGeo = new THREE.CylinderGeometry(0.025, 0.025, 2.75, 8);
  boomGeo.rotateZ(Math.PI / 2);
  const boom = new THREE.Mesh(boomGeo, busMat);
  sat.add(boom);

  const panelGeo = new THREE.BoxGeometry(1.15, 0.035, 0.54);
  const leftWing = new THREE.Mesh(panelGeo, solarMat);
  leftWing.position.set(-1.12, 0, 0);
  sat.add(leftWing);

  const rightWing = new THREE.Mesh(panelGeo, solarMat);
  rightWing.position.set(1.12, 0, 0);
  sat.add(rightWing);

  // Downlink phased-array nadir plate
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.18, 0.12, 12), trimMat);
  antenna.position.y = -0.22;
  sat.add(antenna);

  // Subtle beacon dome
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 12), beaconMat);
  beacon.position.set(0.32, 0.28, 0.16);
  sat.add(beacon);

  return sat;
}

export function Orbital4DViewer({
  station,
  satelliteName = 'STARLINK-NZ',
  elevationDeg = 52,
  rangeKm = 610,
  rainFadeDb = 0.45,
  theme = 'dark',
  heightClass = 'h-[430px] sm:h-[490px]',
}: Orbital4DViewerProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(true);
  const [timeOffsetMin, setTimeOffsetMin] = useState(0);
  const [preset, setPreset] = useState<CameraPreset>('orbit');
  const [showRibbon, setShowRibbon] = useState(true);
  const [showRainVolume, setShowRainVolume] = useState(true);
  const [showBeam, setShowBeam] = useState(true);
  const [dockOpen, setDockOpen] = useState(true);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [speed, setSpeed] = useState<0.5 | 1 | 3>(1);

  const stateRef = useRef({
    isPlaying,
    timeOffsetMin,
    speed,
    showRibbon,
    showRainVolume,
    showBeam,
    rainFadeDb,
    targetPreset: null as CameraPreset | null,
  });

  useEffect(() => {
    stateRef.current.isPlaying = isPlaying;
  }, [isPlaying]);
  useEffect(() => {
    stateRef.current.timeOffsetMin = timeOffsetMin;
  }, [timeOffsetMin]);
  useEffect(() => {
    stateRef.current.speed = speed;
  }, [speed]);
  useEffect(() => {
    stateRef.current.showRibbon = showRibbon;
  }, [showRibbon]);
  useEffect(() => {
    stateRef.current.showRainVolume = showRainVolume;
  }, [showRainVolume]);
  useEffect(() => {
    stateRef.current.showBeam = showBeam;
  }, [showBeam]);
  useEffect(() => {
    stateRef.current.rainFadeDb = rainFadeDb;
  }, [rainFadeDb]);

  // Keyboard shortcut H to toggle dock visibility
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key.toLowerCase() === 'h') {
        setDockOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const triggerPreset = (next: CameraPreset) => {
    setPreset(next);
    stateRef.current.targetPreset = next;
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isDark = theme === 'dark';

    // Detect software WebGL strictly from renderer string
    const isSoftwareGl = (() => {
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2') || probe.getContext('webgl');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param) || '');
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = isDark ? 1.12 : 1.05;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth || 800, container.clientHeight || 460);

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglUnavailable(true);
    };
    const onContextRestored = () => {
      setWebglUnavailable(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    const bgHex = isDark ? 0x070b14 : 0xeef3f8;
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.FogExp2(bgHex, 0.017);

    // Procedural studio environment map for realistic PBR reflections
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(
      42,
      (container.clientWidth || 800) / Math.max(1, container.clientHeight || 460),
      0.1,
      140
    );
    camera.position.set(...CAMERA_PRESETS.orbit.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = 3.2;
    controls.maxDistance = 38;
    controls.maxPolarAngle = Math.PI / 2 - 0.04;
    controls.target.set(...CAMERA_PRESETS.orbit.target);
    controls.addEventListener('start', () => {
      stateRef.current.targetPreset = null;
    });
    controls.update();

    // 3-point warm/cool studio lighting rig
    const hemi = new THREE.HemisphereLight(isDark ? 0xbae6fd : 0xf0f9ff, isDark ? 0x1e293b : 0x64748b, 0.9);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.15);
    keyLight.position.set(11, 16, 10);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -12;
    keyLight.shadow.camera.right = 12;
    keyLight.shadow.camera.top = 12;
    keyLight.shadow.camera.bottom = -12;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.95);
    rimLight.position.set(-12, 9, -11);
    scene.add(rimLight);

    // Coordinate ground plane + horizon fade
    const gridTex = createCoordinateGridTexture(isDark, renderer.capabilities.getMaxAnisotropy());
    const groundMat = new THREE.MeshStandardMaterial({
      map: gridTex,
      roughness: 0.94,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    const ground = new THREE.Mesh(new THREE.CircleGeometry(30, 64), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    // Soft radial contact shadow under dish base
    const shadowTex = createContactShadowTexture();
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    });
    const contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 5.2), shadowMat);
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.02;
    scene.add(contactShadow);

    // Calibrated ground elevation ring (300 km alert perimeter scale)
    const ringGeo = new THREE.RingGeometry(10.8, 10.95, 72);
    const ringMat = new THREE.MeshBasicMaterial({
      color: isDark ? 0x38bdf8 : 0x0284c7,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const horizonRing = new THREE.Mesh(ringGeo, ringMat);
    horizonRing.rotation.x = -Math.PI / 2;
    horizonRing.position.y = 0.03;
    scene.add(horizonRing);

    // Grounded Phased-Array Dish Station
    const { group: dishGroup, dishHead } = buildPhasedArrayDishGroup(isDark);
    scene.add(dishGroup);

    // Orbiting Satellite
    const satGroup = buildSatelliteGroup();
    scene.add(satGroup);

    // 4D Spacetime Trajectory Ribbon (-30m .. +60m)
    const pastPoints: THREE.Vector3[] = [];
    for (let t = -30; t <= 0; t += 2) {
      pastPoints.push(computeSpacetimePoint(t, new THREE.Vector3()));
    }
    const futurePoints: THREE.Vector3[] = [];
    for (let t = 0; t <= 60; t += 2) {
      futurePoints.push(computeSpacetimePoint(t, new THREE.Vector3()));
    }
    const pastTubeGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pastPoints), 48, 0.055, 8, false);
    const futureTubeGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(futurePoints), 64, 0.065, 8, false);

    const ribbonGroup = new THREE.Group();
    const pastRibbon = new THREE.Mesh(
      pastTubeGeo,
      new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.65 })
    );
    const futureRibbon = new THREE.Mesh(
      futureTubeGeo,
      new THREE.MeshBasicMaterial({ color: 0x0ea5e9, transparent: true, opacity: 0.78 })
    );
    ribbonGroup.add(pastRibbon, futureRibbon);

    // Instanced time-marker nodes along the 4D trajectory
    const nodeGeo = new THREE.SphereGeometry(0.11, 10, 10);
    const nodeMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.35,
      roughness: 0.25,
      metalness: 0.5,
    });
    const markerTimes = [-30, -20, -10, 0, 10, 20, 30, 40, 50, 60];
    const nodes = new THREE.InstancedMesh(nodeGeo, nodeMat, markerTimes.length);
    const dummy = new THREE.Object3D();
    markerTimes.forEach((tm, idx) => {
      computeSpacetimePoint(tm, dummy.position);
      dummy.scale.setScalar(tm === 0 ? 1.35 : 0.9);
      dummy.updateMatrix();
      nodes.setMatrixAt(idx, dummy.matrix);
    });
    nodes.instanceMatrix.needsUpdate = true;
    nodes.computeBoundingSphere();
    ribbonGroup.add(nodes);
    scene.add(ribbonGroup);

    // 4D Volumetric Rain-Fade Strata Layers
    const rainGroup = new THREE.Group();
    const rainLayers: THREE.Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const layerMat = new THREE.MeshStandardMaterial({
        color: i >= 2 ? 0xf59e0b : 0x0284c7,
        transparent: true,
        opacity: 0.14 + i * 0.03,
        roughness: 0.9,
        metalness: 0,
        depthWrite: false,
      });
      const slab = new THREE.Mesh(new THREE.BoxGeometry(6.2 - i * 0.65, 0.22, 4.6 - i * 0.45), layerMat);
      slab.position.set(-1.1 + i * 0.25, 2.8 + i * 0.48, -0.4);
      slab.renderOrder = 2;
      rainLayers.push(slab);
      rainGroup.add(slab);
    }
    scene.add(rainGroup);

    // Dynamic RF Link Beam Cone (cylinder aligned from dish head to satellite)
    const beamGeo = new THREE.CylinderGeometry(0.18, 0.06, 1, 16, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const beamMesh = new THREE.Mesh(beamGeo, beamMat);
    beamMesh.renderOrder = 3;
    scene.add(beamMesh);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let disposed = false;
    let frameId = 0;
    let simMinutes = stateRef.current.timeOffsetMin;
    let lastNow = performance.now();
    let lastUiSync = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = typeof gl.fenceSync === 'function' ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const st = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (st === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.08, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;

      const s = stateRef.current;
      if (s.isPlaying) {
        simMinutes += dt * 4.5 * s.speed;
        if (simMinutes > 60) simMinutes = -30;
        if (now - lastUiSync > 250) {
          lastUiSync = now;
          setTimeOffsetMin(Math.round(simMinutes));
        }
      } else {
        simMinutes = s.timeOffsetMin;
      }

      // Update satellite 4D position
      computeSpacetimePoint(simMinutes, satGroup.position);
      satGroup.lookAt(0, 1.9, 0);

      // Gently aim dish head toward satellite
      dishHead.lookAt(satGroup.position);
      dishHead.rotateX(Math.PI / 2 - 0.12);
      // Keep dish head anchored gracefully
      dishHead.rotation.x = THREE.MathUtils.clamp(dishHead.rotation.x, -0.55, 0.55);
      dishHead.rotation.z = THREE.MathUtils.clamp(dishHead.rotation.z, -0.55, 0.55);

      // Update RF beam connecting dish head to satellite
      beamMesh.visible = s.showBeam;
      if (s.showBeam) {
        _vecA.set(0, 1.98, 0);
        _vecB.copy(satGroup.position);
        const dist = _vecA.distanceTo(_vecB);
        beamMesh.position.lerpVectors(_vecA, _vecB, 0.5);
        beamMesh.scale.set(1, dist, 1);
        _vecTarget.subVectors(_vecB, _vecA).normalize();
        _quat.setFromUnitVectors(_up, _vecTarget);
        beamMesh.quaternion.copy(_quat);
        beamMat.color.setHex(s.rainFadeDb >= 2.2 ? 0xf59e0b : s.rainFadeDb >= 4.0 ? 0xf43f5e : 0x38bdf8);
      }

      // Visibility toggles & subtle rain drift
      ribbonGroup.visible = s.showRibbon;
      rainGroup.visible = s.showRainVolume;
      if (s.showRainVolume) {
        const drift = Math.sin(now * 0.00055) * 0.65;
        rainLayers.forEach((layer, i) => {
          layer.position.x = -0.9 + i * 0.22 + drift * (0.6 + i * 0.15);
          const mat = layer.material as THREE.MeshStandardMaterial;
          mat.opacity = THREE.MathUtils.clamp(0.08 + (s.rainFadeDb / 6) * 0.22 + i * 0.02, 0.06, 0.34);
        });
      }

      // Smooth damped camera preset transitions
      if (s.targetPreset) {
        const p = CAMERA_PRESETS[s.targetPreset];
        camera.position.x = THREE.MathUtils.damp(camera.position.x, p.pos[0], 5.5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, p.pos[1], 5.5, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, p.pos[2], 5.5, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, p.target[0], 5.5, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, p.target[1], 5.5, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, p.target[2], 5.5, dt);
        if (camera.position.distanceTo(_vecA.set(...p.pos)) < 0.08) {
          s.targetPreset = null;
        }
      }

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    };

    const onResize = () => {
      if (!container || disposed) return;
      const w = container.clientWidth || 800;
      const h = Math.max(1, container.clientHeight || 460);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(container);

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      controls.dispose();
      envTex.dispose();
      gridTex.dispose();
      shadowTex.dispose();
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
      renderer.dispose();
    };
  }, [theme]);

  return (
    <div
      className={`relative w-full overflow-hidden rounded-xl border border-slate-200 bg-[#070b14] dark:border-slate-800 ${heightClass}`}
    >
      {/* Dedicated WebGL Mount Container */}
      <div ref={mountRef} className="h-full w-full" />

      {webglUnavailable && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/95 px-6 text-center text-slate-200">
          <p className="text-sm font-semibold">WebGL 4D Viewport Unavailable</p>
          <p className="mt-1 max-w-md text-xs text-slate-400">
            This device or browser restricted WebGL rendering. Switch to the 4D Rendered Plates gallery below to inspect full-resolution visualizations.
          </p>
        </div>
      )}

      {/* Minimal Top-Left Spec Badge (No backdrop-blur over WebGL, no pulsating dots) */}
      <div className="pointer-events-none absolute top-3 left-3 max-w-[92%] rounded-lg border border-slate-700/80 bg-slate-950/85 px-3 py-2 text-slate-100">
        <p className="text-xs font-semibold tracking-tight text-white">4D Orbital &amp; Dish Studio</p>
        <p className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-300">
          {station?.name || 'Pukekohe'} · {satelliteName} · El {elevationDeg.toFixed(0)}° · {Math.round(rangeKm)} km · Fade{' '}
          {rainFadeDb.toFixed(2)} dB
        </p>
      </div>

      {/* Collapsible Unified Bottom Control Dock */}
      <div className="pointer-events-none absolute inset-x-0 bottom-3 flex flex-col items-center px-3">
        <button
          type="button"
          onClick={() => setDockOpen((v) => !v)}
          className="pointer-events-auto mb-1 inline-flex items-center gap-1.5 rounded-t-lg border border-b-0 border-slate-700 bg-slate-950/90 px-3 py-1 text-[11px] font-medium text-slate-200 hover:text-white"
        >
          {dockOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
          {dockOpen ? 'Hide Controls' : 'Show Controls'}
        </button>

        {dockOpen && (
          <div className="pointer-events-auto flex w-full max-w-[920px] flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-700 bg-slate-950/92 px-3 py-2.5 text-xs text-slate-200">
            {/* Play + 4D Time Offset Scrubber */}
            <div className="flex flex-1 min-w-[200px] items-center gap-2">
              <button
                type="button"
                onClick={() => setIsPlaying((p) => !p)}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-500 text-slate-950 hover:bg-sky-400"
                title={isPlaying ? 'Pause 4D playback' : 'Play 4D playback'}
              >
                {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              </button>
              <label className="flex flex-1 items-center gap-2">
                <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-300">
                  T{timeOffsetMin >= 0 ? `+${timeOffsetMin}` : timeOffsetMin}m
                </span>
                <input
                  type="range"
                  min={-30}
                  max={60}
                  step={1}
                  value={timeOffsetMin}
                  onChange={(e) => {
                    setIsPlaying(false);
                    setTimeOffsetMin(Number(e.target.value));
                  }}
                  className="h-1.5 flex-1 cursor-pointer accent-sky-400"
                />
              </label>
              <div className="flex shrink-0 items-center gap-0.5 rounded-md bg-slate-900 p-0.5 font-mono text-[10px]">
                {([0.5, 1, 3] as const).map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    onClick={() => setSpeed(sp)}
                    className={`rounded px-1.5 py-0.5 ${
                      speed === sp ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {sp}×
                  </button>
                ))}
              </div>
            </div>

            {/* Camera Presets */}
            <div className="flex items-center gap-1 rounded-lg bg-slate-900 p-0.5">
              {(['orbit', 'dish', 'top'] as CameraPreset[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => triggerPreset(p)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium whitespace-nowrap ${
                    preset === p ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {p === 'orbit' ? 'Orbit 4D' : p === 'dish' ? 'Dish' : 'Top-Down'}
                </button>
              ))}
              <button
                type="button"
                onClick={() => triggerPreset('orbit')}
                className="rounded-md p-1 text-slate-400 hover:text-white"
                title="Reset camera"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Layer Toggles */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setShowRibbon((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium whitespace-nowrap ${
                  showRibbon
                    ? 'border-sky-500/60 bg-sky-500/20 text-sky-200'
                    : 'border-slate-700 bg-slate-900 text-slate-400'
                }`}
              >
                <Layers className="h-3 w-3" />
                Ribbon
              </button>
              <button
                type="button"
                onClick={() => setShowRainVolume((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium whitespace-nowrap ${
                  showRainVolume
                    ? 'border-amber-500/60 bg-amber-500/20 text-amber-200'
                    : 'border-slate-700 bg-slate-900 text-slate-400'
                }`}
              >
                <CloudRain className="h-3 w-3" />
                Rain 4D
              </button>
              <button
                type="button"
                onClick={() => setShowBeam((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium whitespace-nowrap ${
                  showBeam
                    ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-200'
                    : 'border-slate-700 bg-slate-900 text-slate-400'
                }`}
              >
                <Radio className="h-3 w-3" />
                RF Beam
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
