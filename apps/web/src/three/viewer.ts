import { extensionOf, upAxisOf, type ModelFormat } from '@alvea/model';
import {
  Box3,
  Color,
  DirectionalLight,
  DoubleSide,
  GridHelper,
  Group,
  LoadingManager,
  Mesh,
  MeshStandardMaterial,
  NeutralToneMapping,
  PMREMGenerator,
  PerspectiveCamera,
  Points,
  PointsMaterial,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  type BufferGeometry,
  type Material,
  type Object3D,
  type Texture,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

/**
 * The 3D viewer (decision 0016), on three.js. Loaded on demand. Draws only
 * when something changes: an open model costs nothing while nobody turns it.
 */

export interface ModelInfo {
  /** Width, depth and height, in the file's own units. */
  size: { x: number; y: number; z: number };
  /** mm for printing formats, m for glTF; unknown otherwise. */
  unit: 'mm' | 'm' | null;
  triangles: number;
}

/** Files only bring what they contain: a model never calls another site. */
function closedManager() {
  const manager = new LoadingManager();
  manager.setURLModifier((url) => (/^(?:data|blob):/.test(url) ? url : 'data:,'));
  return manager;
}

const themeColor = (name: string, fallback: string) => new Color(getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback);

/** For formats that say nothing of their material: the theme's resin. */
function plainMaterial(geometry?: BufferGeometry) {
  const colored = geometry?.hasAttribute('color') ?? false;
  return new MeshStandardMaterial({ color: colored ? '#ffffff' : themeColor('--model-color', '#e8b46a'), vertexColors: colored, roughness: 0.55, metalness: 0.05, side: DoubleSide });
}

function fromGeometry(geometry: BufferGeometry): Object3D {
  if (!geometry.hasAttribute('normal')) geometry.computeVertexNormals();
  return new Mesh(geometry, plainMaterial(geometry));
}

async function parse(blob: Blob, format: ModelFormat): Promise<Object3D> {
  const manager = closedManager();
  switch (format) {
    case 'glb':
    case 'gltf': {
      const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([import('three/examples/jsm/loaders/GLTFLoader.js'), import('three/examples/jsm/libs/meshopt_decoder.module.js')]);
      const loader = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder);
      return (await loader.parseAsync(await blob.arrayBuffer(), '')).scene;
    }
    case 'stl': {
      const { STLLoader } = await import('three/examples/jsm/loaders/STLLoader.js');
      return fromGeometry(new STLLoader(manager).parse(await blob.arrayBuffer()));
    }
    case 'ply': {
      const { PLYLoader } = await import('three/examples/jsm/loaders/PLYLoader.js');
      const geometry = new PLYLoader(manager).parse(await blob.arrayBuffer());
      if (geometry.index) return fromGeometry(geometry);
      // A scan: points without faces.
      geometry.computeBoundingSphere();
      const size = (geometry.boundingSphere?.radius ?? 1) / 250;
      return new Points(geometry, new PointsMaterial({ size, vertexColors: geometry.hasAttribute('color'), color: geometry.hasAttribute('color') ? '#ffffff' : themeColor('--model-color', '#e8b46a') }));
    }
    case 'obj': {
      const { OBJLoader } = await import('three/examples/jsm/loaders/OBJLoader.js');
      const group = new OBJLoader(manager).parse(await blob.text());
      // Its materials are in another file, which is not here.
      group.traverse((o) => {
        if (o instanceof Mesh) o.material = plainMaterial(o.geometry as BufferGeometry);
      });
      return group;
    }
    case '3mf': {
      const { ThreeMFLoader } = await import('three/examples/jsm/loaders/3MFLoader.js');
      return new ThreeMFLoader(manager).parse(await blob.arrayBuffer());
    }
    case 'fbx': {
      const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
      return new FBXLoader(manager).parse(await blob.arrayBuffer(), '');
    }
    case 'dae': {
      const { ColladaLoader } = await import('three/examples/jsm/loaders/ColladaLoader.js');
      const collada = new ColladaLoader(manager).parse(await blob.text(), '');
      if (!collada) throw new Error('fichier illisible');
      return collada.scene;
    }
  }
}

function dispose(root: Object3D) {
  root.traverse((o) => {
    if (!(o instanceof Mesh || o instanceof Points)) return;
    (o.geometry as BufferGeometry).dispose();
    for (const m of [o.material].flat() as Material[]) {
      for (const v of Object.values(m)) if (v && typeof v === 'object' && 'isTexture' in v) (v as Texture).dispose();
      m.dispose();
    }
  });
}

/** The model standing on the ground, centred, with its measures. */
async function prepare(blob: Blob, name: string, up: 'y' | 'z'): Promise<{ root: Group; info: ModelInfo; radius: number }> {
  const format = extensionOf(name) as ModelFormat;
  let model: Object3D;
  try {
    model = await parse(blob, format);
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    if (/DRACO/i.test(why)) throw new Error('Ce modèle est compressé avec Draco. Réexporte-le sans cette compression.');
    throw new Error(format === 'gltf' ? 'Ce .gltf s’appuie sur d’autres fichiers. Exporte-le en .glb, qui contient tout.' : 'Ce modèle n’a pas pu être lu : fichier abîmé, ou variante du format que la visionneuse ne connaît pas.');
  }
  // Without normals a surface takes no light and comes out black.
  model.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const geometry = o.geometry as BufferGeometry;
    if (!geometry.hasAttribute('normal')) geometry.computeVertexNormals();
    // Exporters write "no material" as plain black: shown as such, a shape is a hole.
    const isUnset = (m: Material) => {
      const { color, map } = m as MeshStandardMaterial;
      return color?.getHex() === 0 && !map;
    };
    if ([o.material].flat().every((m) => isUnset(m as Material))) o.material = plainMaterial(geometry);
  });
  const turn = new Group();
  turn.add(model);
  if (up === 'z') turn.rotation.x = -Math.PI / 2;
  const root = new Group();
  root.add(turn);
  root.updateMatrixWorld(true);
  const box = new Box3().setFromObject(root, true);
  if (box.isEmpty()) {
    dispose(root);
    throw new Error('Ce modèle est vide.');
  }
  const size = box.getSize(new Vector3());
  const center = box.getCenter(new Vector3());
  root.position.set(-center.x, -box.min.y, -center.z);

  let triangles = 0;
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const g = o.geometry as BufferGeometry;
    triangles += (g.index ? g.index.count : (g.getAttribute('position')?.count ?? 0)) / 3;
  });
  const unit = format === 'stl' || format === '3mf' ? 'mm' : format === 'glb' || format === 'gltf' ? 'm' : null;
  return { root, info: { size: { x: size.x, y: size.z, z: size.y }, unit, triangles: Math.round(triangles) }, radius: size.length() / 2 || 1 };
}

/** A renderer, its lights and a camera looking at the model from above its shoulder. */
function stage(width: number, height: number, canvas?: HTMLCanvasElement) {
  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: !canvas });
  } catch {
    throw new Error('Ce navigateur ne peut pas afficher de 3D ici (WebGL indisponible).');
  }
  renderer.outputColorSpace = SRGBColorSpace;
  // Keeps colours as their author chose them.
  renderer.toneMapping = NeutralToneMapping;
  renderer.setSize(width, height, false);
  const scene = new Scene();
  const pmrem = new PMREMGenerator(renderer);
  const environment = pmrem.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = environment.texture;
  scene.environmentIntensity = 0.55;
  const key = new DirectionalLight('#fff4e4', 1.5);
  key.position.set(3, 5, 4);
  scene.add(key);
  const camera = new PerspectiveCamera(38, width / height, 0.01, 1000);
  return {
    renderer,
    scene,
    camera,
    end() {
      environment.dispose();
      pmrem.dispose();
      renderer.dispose();
      // Browsers allow only a handful of 3D contexts: give this one back now.
      renderer.forceContextLoss();
    },
  };
}

function frame(camera: PerspectiveCamera, radius: number, height: number): Vector3 {
  const target = new Vector3(0, height / 2, 0);
  const vertical = (camera.fov * Math.PI) / 360;
  const narrow = Math.min(vertical, Math.atan(Math.tan(vertical) * camera.aspect));
  const distance = (radius / Math.sin(narrow)) * 1.08;
  camera.position.copy(target).add(new Vector3(0.75, 0.55, 1).normalize().multiplyScalar(distance));
  camera.near = distance / 100;
  camera.far = distance * 20;
  camera.lookAt(target);
  camera.updateProjectionMatrix();
  return target;
}

export interface Viewer {
  info: ModelInfo;
  recenter(): void;
  setWireframe(on: boolean): void;
  dispose(): void;
}

/** Shows a model in a canvas that follows its box, to turn, move and zoom. */
export async function openViewer(canvas: HTMLCanvasElement, blob: Blob, name: string, up: 'y' | 'z', signal: AbortSignal): Promise<Viewer> {
  const { root, info, radius } = await prepare(blob, name, up);
  const box = canvas.getBoundingClientRect();
  if (signal.aborted) {
    dispose(root);
    throw new DOMException('closed', 'AbortError');
  }
  const { renderer, scene, camera, end } = stage(Math.max(1, box.width), Math.max(1, box.height), canvas);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  scene.add(root);

  // A grid whose step reads well: 1, 10, 100… units.
  const step = 10 ** Math.floor(Math.log10(radius));
  const cells = Math.max(4, Math.ceil((radius * 2.4) / step / 2) * 2);
  const line = themeColor('--model-grid', '#8a6a3c');
  const grid = new GridHelper(cells * step, cells, line, line);
  (grid.material as Material).transparent = true;
  (grid.material as Material).opacity = 0.35;
  scene.add(grid);

  const controls = new OrbitControls(camera, canvas);
  controls.maxDistance = radius * 15;
  controls.minDistance = radius / 50;
  const draw = () => renderer.render(scene, camera);
  controls.addEventListener('change', draw);
  const recenter = () => {
    controls.target.copy(frame(camera, radius, info.size.z));
    controls.update();
    draw();
  };
  const resize = new ResizeObserver(() => {
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    draw();
  });
  resize.observe(canvas);
  recenter();

  return {
    info,
    recenter,
    setWireframe(on) {
      root.traverse((o) => {
        if (o instanceof Mesh) for (const m of [o.material].flat() as Material[]) if ('wireframe' in m) (m as MeshStandardMaterial).wireframe = on;
      });
      draw();
    },
    dispose() {
      resize.disconnect();
      controls.dispose();
      dispose(root);
      grid.dispose();
      end();
    },
  };
}

/** A still picture of a model, for cards. */
export async function modelThumb(blob: Blob, name: string): Promise<Blob> {
  const { root, info, radius } = await prepare(blob, name, upAxisOf(extensionOf(name)));
  const { renderer, scene, camera, end } = stage(480, 320);
  try {
    scene.add(root);
    frame(camera, radius, info.size.z);
    renderer.render(scene, camera);
    return await new Promise((resolve, reject) => renderer.domElement.toBlob((b) => (b ? resolve(b) : reject(new Error('empty'))), 'image/webp', 0.85));
  } finally {
    dispose(root);
    end();
  }
}
