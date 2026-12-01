import * as THREE from 'three';
import { createCharacterModel } from './scene3d.js';

const cache = new Map();
let pending = null;

function renderPortraits(characters, size = 192) {
  const canvas = document.createElement('canvas');
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
    powerPreference: 'low-power',
  });
  renderer.setPixelRatio(1);
  renderer.setSize(size, size, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
  camera.position.set(0.35, 1.25, 2.85);
  camera.lookAt(0, 0.56, 0);

  scene.add(new THREE.HemisphereLight(0xfff7e0, 0x9cc7ee, 1.5));
  const key = new THREE.DirectionalLight(0xfff2d8, 2.2);
  key.position.set(1.4, 2.4, 2.2);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0xcfe6ff, 0.8);
  rim.position.set(-1.8, 1.2, -1.2);
  scene.add(rim);

  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.42, 32),
    new THREE.MeshBasicMaterial({ color: 0x3a3350, transparent: true, opacity: 0.14 })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.006;
  scene.add(shadow);

  const result = {};
  for (const character of characters) {
    const model = createCharacterModel(character.id);
    scene.add(model.group);
    renderer.render(scene, camera);
    result[character.id] = renderer.domElement.toDataURL('image/png');
    scene.remove(model.group);
    model.group.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        mats.forEach((m) => m.dispose());
      }
    });
  }
  shadow.geometry.dispose();
  shadow.material.dispose();
  renderer.dispose();
  renderer.forceContextLoss?.();
  return result;
}

// 首页角色卡使用同一套 3D 模型生成头像，失败时自动回退到 emoji
export function loadCharacterPortraits(characters) {
  const list = Array.isArray(characters) ? characters.filter((c) => c && c.id) : [];
  if (!list.length) return Promise.resolve({});
  if (pending) return pending;
  if (list.every((c) => cache.has(c.id))) return Promise.resolve(Object.fromEntries(list.map((c) => [c.id, cache.get(c.id)])));
  pending = new Promise((resolve) => {
    const run = () => {
      try {
        const urls = renderPortraits(list);
        for (const [id, url] of Object.entries(urls)) cache.set(id, url);
        resolve(urls);
      } catch (err) {
        console.warn('角色预览渲染失败，使用 emoji 代替', err);
        resolve({});
      }
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(run, 0));
    else setTimeout(run, 0);
  }).finally(() => {
    pending = null;
  });
  return pending;
}
