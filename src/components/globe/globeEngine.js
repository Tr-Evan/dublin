/**
 * Globe low-poly Three.js (sans React) : terres facettées en relief, océan à facettes, repères de voyages.
 * Chargé en lazy par `TripGlobe.jsx` ; `dispose()` libère tout le contexte WebGL.
 */
import {
  BufferGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PerspectiveCamera,
  Quaternion,
  Raycaster,
  RingGeometry,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { geoEquirectangular, geoPath } from "d3-geo";
import { GLOBE_PALETTE } from "./worldLand";

const DEG = Math.PI / 180;
const LAND_RADIUS = 1.014;
const CLIFF_BOTTOM = 0.99;
const MAX_TILT = 70 * DEG;
const UP = new Vector3(0, 1, 0);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function latLngToVector(lat, lng, radius = 1, target = new Vector3()) {
  const phi = lat * DEG;
  const lambda = lng * DEG;
  return target.set(Math.cos(phi) * Math.sin(lambda), Math.sin(phi), Math.cos(phi) * Math.cos(lambda)).multiplyScalar(radius);
}

function vectorToLatLng(vector) {
  const length = vector.length() || 1;
  return { lat: Math.asin(clamp(vector.y / length, -1, 1)) / DEG, lng: Math.atan2(vector.x, vector.z) / DEG };
}

/** Bruit doux déterministe (relief et nuances), sans dépendance. */
function softNoise(x, y, z) {
  return (Math.sin(x * 4.3 + y * 2.1) * Math.cos(y * 3.7 - z * 1.9) + Math.sin(z * 5.1 + x * 1.3) * 0.5) / 1.5;
}

function hash(x, y, z) {
  const value = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return value - Math.floor(value);
}

/** Masque terre/mer : les terres sont rastérisées une fois en équirectangulaire (d3 gère l'antiméridien). */
function createLandSampler(land, width = 1024, height = 512) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const projection = geoEquirectangular().scale(width / (2 * Math.PI)).translate([width / 2, height / 2]).precision(0.3);
  context.beginPath();
  geoPath(projection, context)(land);
  context.fillStyle = "#000";
  context.fill();
  const pixels = context.getImageData(0, 0, width, height).data;
  canvas.width = 0;
  canvas.height = 0;

  return (lat, lng) => {
    const x = clamp(Math.floor(((lng + 180) / 360) * width), 0, width - 1);
    const y = clamp(Math.floor(((90 - lat) / 180) * height), 0, height - 1);
    return pixels[(y * width + x) * 4 + 3] > 127;
  };
}

const palette = Object.fromEntries(Object.entries(GLOBE_PALETTE).map(([name, hex]) => [name, new Color(hex)]));

const smoothstep = (edge0, edge1, value) => {
  const t = clamp((value - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Teinte des terres : dégradés continus (bruit spatial) plutôt qu'un damier aléatoire. */
function landColor(lat, point) {
  const absolute = Math.abs(lat);
  const field = softNoise(point.x * 2.2, point.y * 2.2, point.z * 2.2) * 0.5 + 0.5;
  const jitter = (hash(point.x, point.y, point.z) - 0.5) * 0.12;
  // Ceintures arides (~15–35°) plus sableuses, zones tempérées et tropicales plus vertes.
  const aridity = smoothstep(10, 18, absolute) * (1 - smoothstep(30, 38, absolute));
  const greenness = clamp(field * 0.9 + 0.15 - aridity * 0.75 + jitter, 0, 1);
  const color = new Color().lerpColors(palette.sand, greenness > 0.5 ? palette.sageDark : palette.sage, greenness > 0.5 ? (greenness - 0.5) * 1.4 : greenness * 1.6);
  if (greenness < 0.25) color.lerp(palette.sandDark, (0.25 - greenness) * 2);
  const snow = smoothstep(56, 68, absolute) + (lat < -55 ? 1 : 0);
  return snow > 0 ? color.lerp(palette.snow, clamp(snow + jitter, 0, 1)) : color;
}

function pushVertex(positions, colors, vector, color) {
  positions.push(vector.x, vector.y, vector.z);
  colors.push(color.r, color.g, color.b);
}

function buildLandGeometry(sampleLand) {
  const base = new IcosahedronGeometry(1, 22);
  const source = base.getAttribute("position");
  const faceCount = source.count / 3;
  const corners = [new Vector3(), new Vector3(), new Vector3()];
  const centroid = new Vector3();
  const keyOf = (vector) => `${Math.round(vector.x * 1e4)},${Math.round(vector.y * 1e4)},${Math.round(vector.z * 1e4)}`;

  const landFaces = [];
  const edges = new Map();
  for (let face = 0; face < faceCount; face += 1) {
    corners.forEach((corner, index) => corner.fromBufferAttribute(source, face * 3 + index));
    centroid.copy(corners[0]).add(corners[1]).add(corners[2]).normalize();
    const center = vectorToLatLng(centroid);
    let votes = sampleLand(center.lat, center.lng) ? 2 : 0;
    for (const corner of corners) {
      const point = vectorToLatLng(corner);
      if (sampleLand(point.lat, point.lng)) votes += 1;
    }
    if (votes < 3) continue;

    const vertices = corners.map((corner) => ({ key: keyOf(corner), vector: corner.clone() }));
    landFaces.push(vertices);
    for (let index = 0; index < 3; index += 1) {
      const from = vertices[index];
      const to = vertices[(index + 1) % 3];
      const edgeKey = from.key < to.key ? `${from.key}|${to.key}` : `${to.key}|${from.key}`;
      const edge = edges.get(edgeKey);
      if (edge) edge.count += 1;
      else edges.set(edgeKey, { count: 1, from, to });
    }
  }
  base.dispose();

  const coastEdges = [...edges.values()].filter((edge) => edge.count === 1);
  const coastVertices = new Set(coastEdges.flatMap((edge) => [edge.from.key, edge.to.key]));
  const radii = new Map();
  const radiusOf = ({ key, vector }) => {
    if (!radii.has(key)) {
      const relief = coastVertices.has(key) ? 0 : Math.max(0, softNoise(vector.x * 3, vector.y * 3, vector.z * 3)) * 0.012 + hash(vector.x, vector.y, vector.z) * 0.002;
      radii.set(key, LAND_RADIUS + relief);
    }
    return radii.get(key);
  };

  const positions = [];
  const colors = [];
  const point = new Vector3();
  for (const vertices of landFaces) {
    centroid.copy(vertices[0].vector).add(vertices[1].vector).add(vertices[2].vector).normalize();
    const color = landColor(vectorToLatLng(centroid).lat, centroid);
    for (const vertex of vertices) pushVertex(positions, colors, point.copy(vertex.vector).multiplyScalar(radiusOf(vertex)), color);
  }

  // Falaises côtières : un quadrilatère par arête de côte, orienté vers la mer (sens du triangle conservé).
  const topFrom = new Vector3();
  const topTo = new Vector3();
  const bottomFrom = new Vector3();
  const bottomTo = new Vector3();
  for (const { from, to } of coastEdges) {
    topFrom.copy(from.vector).multiplyScalar(radiusOf(from));
    topTo.copy(to.vector).multiplyScalar(radiusOf(to));
    bottomFrom.copy(from.vector).multiplyScalar(CLIFF_BOTTOM);
    bottomTo.copy(to.vector).multiplyScalar(CLIFF_BOTTOM);
    for (const vertex of [topFrom, bottomTo, topTo, topFrom, bottomFrom, bottomTo]) pushVertex(positions, colors, vertex, palette.cliff);
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function buildOceanGeometry() {
  const geometry = new IcosahedronGeometry(1, 7);
  const positions = geometry.getAttribute("position");
  const colors = [];
  const point = new Vector3();
  const tone = new Color();
  for (let face = 0; face < positions.count / 3; face += 1) {
    point.fromBufferAttribute(positions, face * 3);
    const depth = softNoise(point.x * 1.6, point.y * 1.6, point.z * 1.6) * 0.5 + 0.5;
    tone.lerpColors(palette.oceanLight, palette.oceanDeep, clamp(depth * 0.8 + hash(point.x, point.y + face * 0.001, point.z) * 0.2, 0, 1));
    for (let index = 0; index < 3; index += 1) colors.push(tone.r, tone.g, tone.b);
  }
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

// Géométries partagées par tous les repères.
function createPinGeometries() {
  const stem = new CylinderGeometry(0.0042, 0.0042, 1, 6);
  stem.translate(0, 0.5, 0);
  const halo = new RingGeometry(0.55, 1, 40);
  halo.rotateX(-Math.PI / 2);
  return { stem, head: new SphereGeometry(1, 18, 12), halo, hit: new SphereGeometry(1, 8, 6) };
}

/**
 * @param {HTMLElement} container
 * @param {{ land: object, initialView?: {lat:number,lng:number}, reducedMotion?: boolean,
 *   onHover?: (id: string|null) => void, onSelect?: (id: string|null) => void, onContextLost?: () => void }} options
 */
export function createGlobeEngine(container, { land, initialView, reducedMotion = false, onHover, onSelect, onContextLost }) {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  Object.assign(canvas.style, { display: "block", width: "100%", height: "100%", touchAction: "pan-y", cursor: "grab", outline: "none" });
  canvas.setAttribute("aria-hidden", "true");
  container.appendChild(canvas);

  const scene = new Scene();
  const camera = new PerspectiveCamera(32, 1, 0.1, 50);
  scene.add(new HemisphereLight("#fffaf2", "#bfae96", 2.1));
  const sun = new DirectionalLight("#fff0dc", 1.9);
  sun.position.set(-2.4, 2.2, 3.2);
  scene.add(sun);

  const globe = new Group();
  scene.add(globe);
  const ocean = new Mesh(buildOceanGeometry(), new MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  const landMesh = new Mesh(buildLandGeometry(createLandSampler(land)), new MeshLambertMaterial({ vertexColors: true, flatShading: true, side: DoubleSide }));
  globe.add(ocean, landMesh);

  const pinLayer = new Group();
  globe.add(pinLayer);
  const pinGeometries = createPinGeometries();
  const pins = new Map();
  const labels = new Map();
  let activeId = null;
  let hoveredId = null;

  // Rotation : x = latitude, y = -longitude amène le point (lat, lng) face à la caméra.
  const rotation = { x: clamp((initialView?.lat ?? 28) * DEG, -MAX_TILT, MAX_TILT), y: -(initialView?.lng ?? 8) * DEG };
  const target = { ...rotation };
  const velocity = { x: 0, y: 0 };
  let dragging = null;
  let holdUntil = performance.now() + 2500;
  let size = { width: 1, height: 1 };

  function resize() {
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (!width || !height) return;
    size = { width, height };
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    const halfVertical = (camera.fov * DEG) / 2;
    const halfHorizontal = Math.atan(Math.tan(halfVertical) * camera.aspect);
    camera.position.set(0, 0, (1.16 / Math.sin(Math.min(halfVertical, halfHorizontal))) * 1.02);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
  }

  function disposePin(pin) {
    pinLayer.remove(pin.group);
    pin.materials.forEach((material) => material.dispose());
  }

  function setPins(nextPins) {
    const nextIds = new Set(nextPins.map((pin) => pin.id));
    for (const [id, pin] of pins) {
      if (!nextIds.has(id)) {
        disposePin(pin);
        pins.delete(id);
      }
    }
    for (const data of nextPins) {
      const existing = pins.get(data.id);
      if (existing && existing.lat === data.lat && existing.lng === data.lng && existing.color === data.color) continue;
      if (existing) disposePin(existing);

      const color = new Color(data.color);
      const materials = [
        new MeshLambertMaterial({ color: color.clone().multiplyScalar(0.8) }),
        new MeshBasicMaterial({ color }),
        new MeshBasicMaterial({ color, transparent: true, opacity: 0.4, depthWrite: false, side: DoubleSide }),
        new MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
      ];
      const group = new Group();
      const normal = latLngToVector(data.lat, data.lng);
      group.position.copy(normal).multiplyScalar(LAND_RADIUS + 0.004);
      group.quaternion.copy(new Quaternion().setFromUnitVectors(UP, normal));
      const stem = new Mesh(pinGeometries.stem, materials[0]);
      const head = new Mesh(pinGeometries.head, materials[1]);
      const halo = new Mesh(pinGeometries.halo, materials[2]);
      const hit = new Mesh(pinGeometries.hit, materials[3]);
      hit.userData.pinId = data.id;
      halo.position.y = 0.002;
      group.add(stem, head, halo, hit);
      pinLayer.add(group);
      pins.set(data.id, { ...data, group, stem, head, halo, hit, materials, normal, emphasis: existing?.emphasis ?? 0, phase: Math.random() });
    }
  }

  function focus(lat, lng, { hold = 9000 } = {}) {
    target.x = clamp(lat * DEG, -MAX_TILT, MAX_TILT);
    const desired = -lng * DEG;
    const twoPi = Math.PI * 2;
    target.y = rotation.y + ((((desired - rotation.y) % twoPi) + 3 * Math.PI) % twoPi) - Math.PI;
    velocity.x = 0;
    velocity.y = 0;
    holdUntil = performance.now() + hold;
  }

  function setActive(id) {
    activeId = id ?? null;
  }

  function setLabelElement(id, element) {
    if (element) labels.set(id, element);
    else labels.delete(id);
  }

  // --- Interaction -------------------------------------------------------
  const raycaster = new Raycaster();
  const pointer = new Vector2();
  const worldPoint = new Vector3();
  const cameraDirection = new Vector3();

  function pick(clientX, clientY) {
    const bounds = canvas.getBoundingClientRect();
    pointer.set(((clientX - bounds.left) / bounds.width) * 2 - 1, -((clientY - bounds.top) / bounds.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    cameraDirection.copy(camera.position).normalize();
    const hits = raycaster.intersectObjects([...pins.values()].map((pin) => pin.hit), false);
    for (const hit of hits) {
      const pin = pins.get(hit.object.userData.pinId);
      if (pin && pin.group.getWorldPosition(worldPoint).normalize().dot(cameraDirection) > 0.15) return pin.id;
    }
    return null;
  }

  function setHovered(id) {
    if (id === hoveredId) return;
    hoveredId = id;
    canvas.style.cursor = id ? "pointer" : dragging ? "grabbing" : "grab";
    onHover?.(id);
  }

  function handlePointerDown(event) {
    if (event.button !== 0) return;
    dragging = { id: event.pointerId, startX: event.clientX, startY: event.clientY, lastX: event.clientX, lastY: event.clientY, lastTime: performance.now(), moved: false };
    velocity.x = 0;
    velocity.y = 0;
    canvas.setPointerCapture?.(event.pointerId);
  }

  function handlePointerMove(event) {
    if (dragging && dragging.id === event.pointerId) {
      const now = performance.now();
      const factor = Math.PI / Math.max(size.width, 320);
      const deltaX = event.clientX - dragging.lastX;
      const deltaY = event.clientY - dragging.lastY;
      if (Math.hypot(event.clientX - dragging.startX, event.clientY - dragging.startY) > 5) {
        dragging.moved = true;
        canvas.style.cursor = "grabbing";
      }
      target.y += deltaX * factor;
      target.x = clamp(target.x + deltaY * factor, -MAX_TILT, MAX_TILT);
      const elapsed = Math.max(1, now - dragging.lastTime) / 1000;
      velocity.y = (deltaX * factor) / elapsed;
      velocity.x = (deltaY * factor) / elapsed;
      Object.assign(dragging, { lastX: event.clientX, lastY: event.clientY, lastTime: now });
      holdUntil = now + 6000;
      return;
    }
    if (event.pointerType === "mouse") setHovered(pick(event.clientX, event.clientY));
  }

  function handlePointerUp(event) {
    if (!dragging || dragging.id !== event.pointerId) return;
    const wasClick = !dragging.moved;
    if (performance.now() - dragging.lastTime > 80) {
      velocity.x = 0;
      velocity.y = 0;
    }
    dragging = null;
    canvas.releasePointerCapture?.(event.pointerId);
    canvas.style.cursor = hoveredId ? "pointer" : "grab";
    if (wasClick) onSelect?.(pick(event.clientX, event.clientY));
  }

  function handlePointerCancel() {
    dragging = null;
    velocity.x = 0;
    velocity.y = 0;
  }

  function handlePointerLeave() {
    if (!dragging) setHovered(null);
  }

  function handleContextLost(event) {
    event.preventDefault();
    stop();
    onContextLost?.();
  }

  canvas.addEventListener("pointerdown", handlePointerDown);
  canvas.addEventListener("pointermove", handlePointerMove);
  canvas.addEventListener("pointerup", handlePointerUp);
  canvas.addEventListener("pointercancel", handlePointerCancel);
  canvas.addEventListener("pointerleave", handlePointerLeave);
  canvas.addEventListener("webglcontextlost", handleContextLost);

  // --- Boucle de rendu (suspendue hors écran ou onglet masqué) -------------
  let frameId = 0;
  let lastTime = 0;
  let onScreen = true;
  const screenPoint = new Vector3();

  function updatePins(deltaSeconds, elapsedSeconds) {
    cameraDirection.copy(camera.position).normalize();
    for (const pin of pins.values()) {
      const highlighted = pin.id === activeId || pin.id === hoveredId;
      pin.emphasis += ((highlighted ? 1 : 0) - pin.emphasis) * (reducedMotion ? 1 : 1 - Math.exp(-deltaSeconds * 10));
      const height = 0.075 + pin.emphasis * 0.05;
      pin.stem.scale.set(1, height, 1);
      pin.head.position.y = height;
      pin.head.scale.setScalar(0.019 + pin.emphasis * 0.011);
      pin.hit.position.y = height;
      pin.hit.scale.setScalar(0.06);
      const cycle = reducedMotion ? 0.35 : (elapsedSeconds / 2.2 + pin.phase) % 1;
      pin.halo.scale.setScalar((0.03 + cycle * 0.05) * (1 + pin.emphasis * 0.6));
      pin.materials[2].opacity = (1 - cycle) * (0.35 + pin.emphasis * 0.3);

      const element = labels.get(pin.id);
      if (!element) continue;
      pin.head.getWorldPosition(screenPoint);
      const facing = worldPoint.copy(screenPoint).normalize().dot(cameraDirection);
      screenPoint.project(camera);
      const x = (screenPoint.x * 0.5 + 0.5) * size.width;
      const y = (-screenPoint.y * 0.5 + 0.5) * size.height;
      const visible = facing > 0.28;
      element.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      element.style.opacity = visible ? String(clamp((facing - 0.28) * 6, 0, 1)) : "0";
      element.style.pointerEvents = visible ? "auto" : "none";
      element.style.zIndex = String(highlighted ? 20 : Math.round(facing * 10));
      if (element.firstElementChild) element.firstElementChild.tabIndex = visible ? 0 : -1;
    }
  }

  function frame(time) {
    frameId = requestAnimationFrame(frame);
    const deltaSeconds = Math.min(0.05, lastTime ? (time - lastTime) / 1000 : 0.016);
    lastTime = time;
    const now = performance.now();

    if (!dragging) {
      target.y += velocity.y * deltaSeconds;
      target.x = clamp(target.x + velocity.x * deltaSeconds, -MAX_TILT, MAX_TILT);
      const decay = Math.exp(-deltaSeconds * 3.2);
      velocity.x *= decay;
      velocity.y *= decay;
      if (!reducedMotion && !activeId && now > holdUntil) target.y += deltaSeconds * 0.07;
    }
    const ease = dragging ? 1 - Math.exp(-deltaSeconds * 28) : reducedMotion ? 1 : 1 - Math.exp(-deltaSeconds * 4);
    rotation.x += (target.x - rotation.x) * ease;
    rotation.y += (target.y - rotation.y) * ease;
    globe.rotation.set(rotation.x, rotation.y, 0);

    updatePins(deltaSeconds, time / 1000);
    renderer.render(scene, camera);
  }

  function start() {
    if (frameId || !onScreen || document.hidden) return;
    lastTime = 0;
    frameId = requestAnimationFrame(frame);
  }

  function stop() {
    cancelAnimationFrame(frameId);
    frameId = 0;
  }

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);
  const visibilityObserver = new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    if (onScreen) start();
    else stop();
  });
  visibilityObserver.observe(container);
  function handleVisibility() {
    if (document.hidden) stop();
    else start();
  }
  document.addEventListener("visibilitychange", handleVisibility);

  resize();
  start();

  function dispose() {
    stop();
    resizeObserver.disconnect();
    visibilityObserver.disconnect();
    document.removeEventListener("visibilitychange", handleVisibility);
    canvas.removeEventListener("pointerdown", handlePointerDown);
    canvas.removeEventListener("pointermove", handlePointerMove);
    canvas.removeEventListener("pointerup", handlePointerUp);
    canvas.removeEventListener("pointercancel", handlePointerCancel);
    canvas.removeEventListener("pointerleave", handlePointerLeave);
    canvas.removeEventListener("webglcontextlost", handleContextLost);
    for (const pin of pins.values()) disposePin(pin);
    pins.clear();
    labels.clear();
    Object.values(pinGeometries).forEach((geometry) => geometry.dispose());
    for (const mesh of [ocean, landMesh]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
  }

  return { setPins, setActive, focus, setLabelElement, dispose };
}
