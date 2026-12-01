import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const BOARD_TOP = 0.16;
const ROAD_TOP = BOARD_TOP;
const ROAD_WIDTH = 0.72;
const CARD_SIZE = 0.56;
const CARD_TOP = 0.3;
const CARD_OFFSET = 0.74;
const PLOT_SIZE = CARD_SIZE;
const PLOT_TOP = 0.12;
const PLOT_INNER = CARD_SIZE * 0.8;
const TILE_SPACING = 1.5;
const TILE_WIDTH = ROAD_WIDTH;
const SIDE_MARGIN = 2.0;
const FRONT_MARGIN = 3.8;
const BACK_MARGIN = 2.0;
const PLAYER_OFFSETS = [
  [-0.16, -0.14],
  [0.16, -0.14],
  [-0.16, 0.16],
  [0.16, 0.16],
];

function fallbackRingCells(count) {
  const n = Math.max(4, Number(count) || 4);
  const width = Math.max(2, Math.round(n / 4));
  const height = Math.max(2, Math.ceil(n / 2) - width + 2);
  const cells = [];
  for (let x = 0; x < width; x++) cells.push({ x, y: 0 });
  for (let y = 1; y < height; y++) cells.push({ x: width - 1, y });
  for (let x = width - 2; x >= 0; x--) cells.push({ x, y: height - 1 });
  for (let y = height - 2; y > 0; y--) cells.push({ x: 0, y });
  return cells.length >= n ? cells.slice(0, n) : cells;
}

function boardGrid(board) {
  const n = Math.max(4, board.length);
  const hasCoords = board.length > 0 && board.every((t) => Number.isFinite(t.gx) && Number.isFinite(t.gy));
  const cells = hasCoords ? board.map((t) => ({ x: Number(t.gx), y: Number(t.gy) })) : fallbackRingCells(n);
  const xs = cells.map((c) => c.x);
  const ys = cells.map((c) => c.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const cols = maxX - minX + 1;
  const rows = maxY - minY + 1;
  const spacing = TILE_SPACING;
  const tileW = TILE_WIDTH;
  const tileScale = 1;
  // 棋盘范围需要同时容纳公路和路旁卡片
  const outerPad = CARD_OFFSET + CARD_SIZE / 2 + 0.08;
  const boardW = (cols - 1) * spacing + outerPad * 2;
  const boardD = (rows - 1) * spacing + outerPad * 2;
  const boardSpan = Math.max(boardW, boardD) / 2 + 0.8;
  const zCenter = (FRONT_MARGIN - BACK_MARGIN) / 2;
  return {
    n,
    cells,
    cols,
    rows,
    minX,
    maxX,
    minY,
    maxY,
    centerX: (minX + maxX) / 2,
    centerY: (minY + maxY) / 2,
    spacing,
    tileW,
    tileScale,
    boardW,
    boardD,
    boardSpan,
    zCenter,
    grassW: boardW + SIDE_MARGIN * 2,
    grassD: boardD + FRONT_MARGIN + BACK_MARGIN,
    plazaZ: boardD / 2 + FRONT_MARGIN * 0.5,
  };
}

const FONT = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif';
const EMOJI_FONT = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';

const SUBJECT_FALLBACK = {
  math: { color: '#4f7cff', soft: '#eaf0ff' },
  chinese: { color: '#ff7a59', soft: '#fff0eb' },
  english: { color: '#16a97a', soft: '#e8fbf3' },
  science: { color: '#a06bff', soft: '#f4ecff' },
};

function roundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function easeOutCubic(k) {
  return 1 - Math.pow(1 - k, 3);
}
function easeInOutQuad(k) {
  return k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
}
function easeOutBack(k) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2);
}
function shortestAngle(from, to) {
  let delta = (to - from) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

function makeCardTexture(tile, accent, surface, compact = false, size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.scale(size / 256, size / 256);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // 完整的卡片底色：外圈科目色 + 内圈浅色
  ctx.fillStyle = accent;
  roundedRect(ctx, 2, 2, 252, 252, 30);
  ctx.fill();
  ctx.fillStyle = surface;
  roundedRect(ctx, 21, 21, 214, 214, 20);
  ctx.fill();

  // 顶部小条：空地卡只显示土地种类（名称在卡片中央），其他格子保持纯色条
  if (tile.type !== 'property') {
    ctx.fillStyle = accent;
    roundedRect(ctx, 96, 24, 64, 12, 6);
    ctx.fill();
  }

  ctx.font = `62px ${EMOJI_FONT}`;
  ctx.fillText(tile.icon || '❓', 128, 84, 180);

  let name = tile.name || '';
  if (compact && name.length > 7) name = `${name.slice(0, 6)}…`;
  ctx.fillStyle = '#3d3a4e';
  if (name.length <= 4) {
    ctx.font = `800 ${compact ? 33 : 37}px ${FONT}`;
    ctx.fillText(name, 128, 154, 200);
  } else {
    ctx.font = `800 ${compact ? 28 : 32}px ${FONT}`;
    const mid = Math.ceil(name.length / 2);
    ctx.fillText(name.slice(0, mid), 128, 144, 200);
    ctx.fillText(name.slice(mid), 128, 178, 200);
  }

  if (tile.price) {
    ctx.fillStyle = '#ffe7a3';
    roundedRect(ctx, 60, 198, 112, 36, 18);
    ctx.fill();
    ctx.fillStyle = '#8a5a12';
    ctx.font = `800 23px ${FONT}`;
    ctx.fillText(`💰 ${tile.price}`, 116, 217, 104);
  } else {
    const label =
      tile.type === 'start' ? '出发' : tile.type === 'event' ? '事件' : tile.type === 'bonus' ? '奖励' : '';
    if (label) {
      ctx.fillStyle = accent;
      roundedRect(ctx, 86, 198, 84, 34, 17);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 21px ${FONT}`;
      ctx.fillText(label, 128, 216);
    }
  }
  return canvas;
}

// 四类土地视觉样式（与服务器 LAND_TYPES 颜色保持一致）
const LAND_STYLES = {
  commercial: { short: '商业', icon: '🏪', color: '#ff7a59', soft: '#fff0eb' },
  residential: { short: '居民', icon: '🏠', color: '#4f7cff', soft: '#eaf0ff' },
  industrial: { short: '工业', icon: '🏭', color: '#7f8ba1', soft: '#f0f3f8' },
  education: { short: '教育', icon: '🎓', color: '#16a97a', soft: '#e8fbf3' },
};
function landStyleOf(tile) {
  return LAND_STYLES[tile && tile.landType] || LAND_STYLES.residential;
}

function makeSpriteTexture(draw, w = 256, h = 256) {  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  draw(ctx, w, h);
  return canvas;
}

function rectPerimeterPoint(t, w, d) {
  const total = 2 * (w + d);
  let s = (((t % 1) + 1) % 1) * total;
  if (s < w) return [w / 2 - s, -d / 2];
  s -= w;
  if (s < d) return [-w / 2, -d / 2 + s];
  s -= d;
  if (s < w) return [-w / 2 + s, d / 2];
  s -= w;
  return [w / 2, d / 2 - s];
}

let asphaltTexture = null;
function getAsphaltTexture() {
  if (asphaltTexture) return asphaltTexture;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#686f7c';
  ctx.fillRect(0, 0, 256, 256);
  // 深浅斑驳，让路面看起来是一整块沥青而不是纯色板
  for (let i = 0; i < 26; i++) {
    const x = Math.random() * 256;
    const y = Math.random() * 256;
    const r = 22 + Math.random() * 48;
    const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, Math.random() > 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(24,28,36,0.055)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // 细小的沥青颗粒
  for (let i = 0; i < 2400; i++) {
    const a = 0.03 + Math.random() * 0.07;
    ctx.fillStyle = Math.random() > 0.45 ? `rgba(255,255,255,${a})` : `rgba(18,22,28,${a})`;
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 0.6 + Math.random() * 1.2, 0.6 + Math.random() * 1.2);
  }
  asphaltTexture = new THREE.CanvasTexture(canvas);
  asphaltTexture.colorSpace = THREE.SRGBColorSpace;
  asphaltTexture.wrapS = asphaltTexture.wrapT = THREE.RepeatWrapping;
  asphaltTexture.repeat.set(3, 3);
  return asphaltTexture;
}

function createGround(scene, layout) {
  const { grassW, grassD, boardW, boardD, zCenter, plazaZ } = layout;
  const group = new THREE.Group();

  const soil = new THREE.Mesh(
    new RoundedBoxGeometry(grassW - 0.3, 0.94, grassD - 0.3, 3, 0.7),
    new THREE.MeshStandardMaterial({ color: '#c68a5d', roughness: 1 })
  );
  soil.position.set(0, -0.78, zCenter);
  soil.receiveShadow = true;
  group.add(soil);

  const grass = new THREE.Mesh(
    new RoundedBoxGeometry(grassW, 0.5, grassD, 4, 0.56),
    new THREE.MeshStandardMaterial({ color: '#79cd6d', roughness: 0.95 })
  );
  grass.position.set(0, -0.13, zCenter);
  grass.receiveShadow = true;
  group.add(grass);

  // 公路本体（沥青带、标线）由 createRoad 沿路径铺设

  // 起点前方的落客广场（放 logo 和骰子）
  const plazaRadius = Math.min(1.42, FRONT_MARGIN * 0.42);
  const plaza = new THREE.Mesh(
    new THREE.CylinderGeometry(plazaRadius, plazaRadius, 0.08, 48),
    new THREE.MeshStandardMaterial({ color: '#fff6dd', roughness: 0.85 })
  );
  plaza.position.set(0, 0.17, plazaZ);
  plaza.receiveShadow = true;
  group.add(plaza);
  const plazaRing = new THREE.Mesh(
    new THREE.TorusGeometry(plazaRadius * 0.98, 0.035, 8, 56),
    new THREE.MeshStandardMaterial({ color: '#eec36b', roughness: 0.55 })
  );
  plazaRing.rotation.x = Math.PI / 2;
  plazaRing.position.set(0, 0.218, plazaZ);
  group.add(plazaRing);

  // 公路两侧的民居与行道树，沿卡片带外侧成排布置
  const decorW = boardW + 1.4;
  const decorD = boardD + 1.4;
  const decorCount = Math.max(10, Math.round((2 * (decorW + decorD)) / 1.9));
  const houseColors = ['#ff9f80', '#7fb2ff', '#ffd166', '#8fd8a0', '#c9a7ff', '#ffb3c7'];
  for (let i = 0; i < decorCount; i++) {
    const [px, pz] = rectPerimeterPoint((i + 0.5) / decorCount, decorW, decorD);
    // 给正前方的品牌广场和骰子留出位置
    if (pz > boardD / 2 && Math.abs(px) < boardW * 0.42) continue;
    if (i % 2 === 0) {
      const level = 1 + (i % 5 === 0 ? 2 : i % 3 === 0 ? 1 : 0);
      const house = createHouse(houseColors[i % houseColors.length], level, 1.45 + Math.random() * 0.35);
      house.position.set(px, 0.13, pz);
      // 房门朝向公路中心
      house.rotation.y = Math.atan2(-px, -pz) + (Math.random() - 0.5) * 0.12;
      group.add(house);
    } else {
      const tree = createTree(1.3 + Math.random() * 0.45);
      tree.position.set(px, 0.1, pz);
      tree.rotation.y = Math.random() * Math.PI * 2;
      group.add(tree);
    }
  }

  // 草地边缘的小树与花朵
  const decorScale = Math.min(2.6, Math.max(1, layout.boardSpan / 5.5));
  const stoneMat = new THREE.MeshStandardMaterial({ color: '#a8b5a0', roughness: 1 });
  const flowerColors = ['#ff8fb1', '#ffd166', '#8cc8ff', '#c7a6ff'];
  const plantCount = Math.round(Math.min(30, 10 + layout.n * 0.08));
  for (let i = 0; i < plantCount; i++) {
    const [px, pz] = rectPerimeterPoint((i + 0.5) / plantCount, grassW - 0.36, grassD - 0.36);
    const x = px + (Math.random() - 0.5) * 0.16;
    const z = pz + zCenter + (Math.random() - 0.5) * 0.16;
    const frontPlaza = z > boardD / 2 + 0.4 && Math.abs(x) < boardW * 0.34;
    if (!frontPlaza && i % 3 === 0) {
      const tree = createTree((0.9 + (i % 3) * 0.12) * decorScale);
      tree.position.set(x, 0.1, z);
      group.add(tree);
    } else if (i % 3 === 1) {
      const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.09 + Math.random() * 0.05, 0), stoneMat);
      stone.position.set(x, 0.15, z);
      stone.rotation.set(Math.random(), Math.random(), Math.random());
      group.add(stone);
    } else {
      const flower = new THREE.Group();
      const stem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.012, 0.016, 0.16, 5),
        new THREE.MeshStandardMaterial({ color: '#4f9e56' })
      );
      stem.position.y = 0.08;
      const head = new THREE.Mesh(
        new THREE.SphereGeometry(0.05, 8, 6),
        new THREE.MeshStandardMaterial({ color: flowerColors[i % flowerColors.length], roughness: 0.7 })
      );
      head.position.y = 0.18;
      flower.add(stem, head);
      flower.position.set(x, 0.12, z);
      group.add(flower);
    }
  }

  scene.add(group);
  return group;
}

function createTree(scale = 1) {
  const tree = new THREE.Group();
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055 * scale, 0.08 * scale, 0.42 * scale, 7),
    new THREE.MeshStandardMaterial({ color: '#a46f45', roughness: 1 })
  );
  trunk.position.y = 0.21 * scale;
  trunk.castShadow = true;
  tree.add(trunk);
  const greens = ['#4fb95b', '#62cc68', '#3fa54d'];
  const layers = [
    { y: 0.56, r: 0.3, color: greens[0] },
    { y: 0.78, r: 0.24, color: greens[1] },
    { y: 0.96, r: 0.16, color: greens[2] },
  ];
  for (const layer of layers) {
    const leaf = new THREE.Mesh(
      new THREE.SphereGeometry(layer.r * scale, 10, 8),
      new THREE.MeshStandardMaterial({ color: layer.color, roughness: 0.85, flatShading: true })
    );
    leaf.position.y = layer.y * scale;
    leaf.castShadow = true;
    tree.add(leaf);
  }
  return tree;
}

function createCloud(scale = 1) {
  const cloud = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true });
  const puffs = [
    [0, 0, 0, 0.42],
    [0.42, 0.05, 0.05, 0.3],
    [-0.42, 0.02, 0.02, 0.3],
    [0.18, 0.24, -0.04, 0.26],
    [-0.16, 0.2, 0.06, 0.24],
  ];
  for (const [x, y, z, r] of puffs) {
    const puff = new THREE.Mesh(new THREE.SphereGeometry(r * scale, 12, 9), mat);
    puff.position.set(x * scale, y * scale, z * scale);
    cloud.add(puff);
  }
  return cloud;
}

function createBalloon() {
  const group = new THREE.Group();
  const balloon = new THREE.Mesh(
    new THREE.SphereGeometry(0.42, 18, 14),
    new THREE.MeshStandardMaterial({ color: '#ff7a59', roughness: 0.55 })
  );
  balloon.scale.y = 1.15;
  balloon.position.y = 0.45;
  balloon.castShadow = true;
  group.add(balloon);
  const stripe = new THREE.Mesh(
    new THREE.TorusGeometry(0.3, 0.025, 6, 24),
    new THREE.MeshStandardMaterial({ color: '#ffd166' })
  );
  stripe.rotation.x = Math.PI / 2;
  stripe.position.y = 0.45;
  group.add(stripe);
  const basket = new THREE.Mesh(
    new THREE.BoxGeometry(0.22, 0.17, 0.22),
    new THREE.MeshStandardMaterial({ color: '#b9835a', roughness: 0.9 })
  );
  basket.position.y = -0.24;
  group.add(basket);
  const ropeMat = new THREE.LineBasicMaterial({ color: '#8a6a4a' });
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const points = [new THREE.Vector3(sx * 0.1, -0.16, sz * 0.1), new THREE.Vector3(sx * 0.18, 0.16, sz * 0.18)];
      group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), ropeMat));
    }
  }
  return group;
}

function createHouse(color, level = 1, scale = 1) {
  const group = new THREE.Group();
  const lv = Math.max(1, Math.min(4, Number(level) || 1));
  const wallMat = new THREE.MeshStandardMaterial({ color: '#fff6e4', roughness: 0.8 });
  const roofMat = new THREE.MeshStandardMaterial({ color, roughness: 0.65 });
  const widths = [0.26, 0.23, 0.2, 0.18];
  let y = 0;
  for (let i = 0; i < lv; i++) {
    const w = widths[Math.min(i, widths.length - 1)];
    const h = i === 0 ? 0.19 : 0.15;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), wallMat);
    wall.position.y = y + h / 2;
    wall.castShadow = true;
    group.add(wall);
    if (i === lv - 1) {
      const roof = new THREE.Mesh(new THREE.ConeGeometry(w * 0.82, 0.16, 4), roofMat);
      roof.rotation.y = Math.PI / 4;
      roof.position.y = y + h + 0.08;
      roof.castShadow = true;
      group.add(roof);
    }
    y += h;
  }
  const door = new THREE.Mesh(
    new THREE.BoxGeometry(0.065, 0.1, 0.015),
    new THREE.MeshStandardMaterial({ color: '#8a5a3b' })
  );
  door.position.set(0, 0.055, 0.131);
  group.add(door);
  if (lv >= 3) {
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.16, 8), wallMat);
    tower.position.set(0.13, y * 0.75, -0.05);
    tower.castShadow = true;
    group.add(tower);
  }
  // 旗杆 + 小旗，让屋顶旗帜不再悬空
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.008, 0.008, 0.24, 6),
    new THREE.MeshStandardMaterial({ color: '#8a6a4a', roughness: 0.8 })
  );
  pole.position.set(0.16, y + 0.08, 0);
  group.add(pole);
  const flag = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.1, 4), new THREE.MeshStandardMaterial({ color }));
  flag.rotation.z = -Math.PI / 2;
  flag.position.set(0.2, y + 0.2, 0);
  group.add(flag);
  group.scale.setScalar(scale);
  return group;
}

// 已购空地（level 0）：泥土地皮 + 业主色栅栏 + 小树苗
function createPlot(color, scale = 1) {
  const group = new THREE.Group();
  const soil = new THREE.Mesh(
    new THREE.BoxGeometry(0.3, 0.024, 0.24),
    new THREE.MeshStandardMaterial({ color: '#cbb894', roughness: 0.95 })
  );
  soil.position.y = 0.012;
  soil.receiveShadow = true;
  group.add(soil);
  const fenceMat = new THREE.MeshStandardMaterial({ color, roughness: 0.7 });
  const w = 0.31;
  const d = 0.25;
  const fh = 0.075;
  const mkRail = (len, x, z, rotY) => {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.014, 0.012), fenceMat);
    rail.position.set(x, fh, z);
    rail.rotation.y = rotY;
    group.add(rail);
  };
  mkRail(w, 0, d / 2, 0);
  mkRail(w, 0, -d / 2, 0);
  mkRail(d, w / 2, 0, Math.PI / 2);
  mkRail(d, -w / 2, 0, Math.PI / 2);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.018, fh * 2, 0.018), fenceMat);
      post.position.set((sx * w) / 2, fh, (sz * d) / 2);
      group.add(post);
    }
  }
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.008, 0.01, 0.05, 6),
    new THREE.MeshStandardMaterial({ color: '#8a6a4a', roughness: 0.9 })
  );
  trunk.position.set(0, 0.05, 0);
  group.add(trunk);
  const sprout = new THREE.Mesh(
    new THREE.SphereGeometry(0.045, 8, 8),
    new THREE.MeshStandardMaterial({ color: '#68bb59', roughness: 0.85 })
  );
  sprout.position.set(0, 0.105, 0);
  sprout.castShadow = true;
  group.add(sprout);
  group.scale.setScalar(scale);
  return group;
}

// 商业用地：商铺（玻璃橱窗 + 遮阳篷 + 平屋顶招牌）
function createShop(color, level = 1, scale = 1) {
  const group = new THREE.Group();
  const lv = Math.max(1, Math.min(4, Number(level) || 1));
  const wallMat = new THREE.MeshStandardMaterial({ color: '#fff1e6', roughness: 0.8 });
  const roofMat = new THREE.MeshStandardMaterial({ color, roughness: 0.6 });
  const glassMat = new THREE.MeshStandardMaterial({ color: '#bfe0f2', roughness: 0.25, metalness: 0.15 });
  const widths = [0.3, 0.28, 0.26, 0.24];
  let y = 0;
  for (let i = 0; i < lv; i++) {
    const w = widths[Math.min(i, widths.length - 1)];
    const h = i === 0 ? 0.17 : 0.13;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, w * 0.8), wallMat);
    wall.position.y = y + h / 2;
    wall.castShadow = true;
    group.add(wall);
    if (i === 0) {
      const glass = new THREE.Mesh(new THREE.BoxGeometry(w * 0.55, h * 0.48, 0.012), glassMat);
      glass.position.set(0, h * 0.42, w * 0.4 + 0.004);
      group.add(glass);
    }
    y += h;
  }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(widths[0] + 0.03, 0.03, widths[0] * 0.8 + 0.03), roofMat);
  roof.position.y = y + 0.015;
  roof.castShadow = true;
  group.add(roof);
  const awning = new THREE.Mesh(new THREE.BoxGeometry(widths[0] * 0.8, 0.012, 0.07), roofMat);
  awning.position.set(0, 0.145, widths[0] * 0.4 + 0.028);
  awning.rotation.x = 0.3;
  group.add(awning);
  group.scale.setScalar(scale);
  return group;
}

// 工业用地：厂房（宽扁多层 + 腰带 + 大铁门 + 冒烟烟囱）
function createFactory(color, level = 1, scale = 1) {
  const group = new THREE.Group();
  const lv = Math.max(1, Math.min(4, Number(level) || 1));
  const wallMat = new THREE.MeshStandardMaterial({ color: '#eceff4', roughness: 0.85 });
  const trimMat = new THREE.MeshStandardMaterial({ color, roughness: 0.6 });
  const widths = [0.36, 0.34, 0.32, 0.3];
  let y = 0;
  for (let i = 0; i < lv; i++) {
    const w = widths[Math.min(i, widths.length - 1)];
    const h = i === 0 ? 0.13 : 0.1;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, w * 0.72), wallMat);
    wall.position.y = y + h / 2;
    wall.castShadow = true;
    group.add(wall);
    const band = new THREE.Mesh(new THREE.BoxGeometry(w + 0.008, 0.024, w * 0.72 + 0.008), trimMat);
    band.position.y = y + h - 0.012;
    group.add(band);
    y += h;
  }
  const gate = new THREE.Mesh(
    new THREE.BoxGeometry(0.09, 0.09, 0.012),
    new THREE.MeshStandardMaterial({ color: '#9aa4b5', metalness: 0.3, roughness: 0.5 })
  );
  gate.position.set(0, 0.046, (widths[0] * 0.72) / 2 + 0.006);
  group.add(gate);
  const chimney = new THREE.Mesh(
    new THREE.CylinderGeometry(0.022, 0.028, 0.2, 8),
    new THREE.MeshStandardMaterial({ color: '#b0876a', roughness: 0.9 })
  );
  chimney.position.set(widths[0] * 0.3, y + 0.1, -widths[0] * 0.18);
  chimney.castShadow = true;
  group.add(chimney);
  const smoke = new THREE.Mesh(
    new THREE.SphereGeometry(0.03, 7, 7),
    new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, opacity: 0.72 })
  );
  smoke.position.set(widths[0] * 0.3, y + 0.235, -widths[0] * 0.18);
  group.add(smoke);
  group.scale.setScalar(scale);
  return group;
}

// 教育用地：学堂（阶梯楼 + 钟楼 + 屋顶小旗）
function createSchool(color, level = 1, scale = 1) {
  const group = new THREE.Group();
  const lv = Math.max(1, Math.min(4, Number(level) || 1));
  const wallMat = new THREE.MeshStandardMaterial({ color: '#fdf7ea', roughness: 0.8 });
  const roofMat = new THREE.MeshStandardMaterial({ color, roughness: 0.6 });
  const widths = [0.32, 0.3, 0.28, 0.26];
  let y = 0;
  for (let i = 0; i < lv; i++) {
    const w = widths[Math.min(i, widths.length - 1)];
    const h = i === 0 ? 0.16 : 0.13;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, w * 0.78), wallMat);
    wall.position.y = y + h / 2;
    wall.castShadow = true;
    group.add(wall);
    y += h;
  }
  const roof = new THREE.Mesh(new THREE.ConeGeometry(widths[0] * 0.6, 0.12, 4), roofMat);
  roof.rotation.y = Math.PI / 4;
  roof.position.y = y + 0.06;
  roof.castShadow = true;
  group.add(roof);
  const tower = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.18, 0.075), wallMat);
  tower.position.set(widths[0] * 0.3, y + 0.09, widths[0] * 0.22);
  tower.castShadow = true;
  group.add(tower);
  const clock = new THREE.Mesh(
    new THREE.CylinderGeometry(0.026, 0.026, 0.012, 10),
    new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4 })
  );
  clock.rotation.x = Math.PI / 2;
  clock.position.set(widths[0] * 0.3, y + 0.13, widths[0] * 0.22 + 0.04);
  group.add(clock);
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.007, 0.007, 0.17, 6),
    new THREE.MeshStandardMaterial({ color: '#8a6a4a', roughness: 0.8 })
  );
  pole.position.set(-widths[0] * 0.34, y + 0.085, 0);
  group.add(pole);
  const flag = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.09, 4), roofMat);
  flag.rotation.z = -Math.PI / 2;
  flag.position.set(-widths[0] * 0.34 + 0.045, y + 0.14, 0);
  group.add(flag);
  group.scale.setScalar(scale);
  return group;
}

// ---------- 建筑建模工具 ----------
function bmMat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...opts });
}
function bmBox(group, w, h, d, mat, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  group.add(mesh);
  return mesh;
}
function bmCyl(group, rt, rb, h, seg, mat, x = 0, y = 0, z = 0, rotZ = 0) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  mesh.position.set(x, y, z);
  mesh.rotation.z = rotZ;
  mesh.castShadow = true;
  group.add(mesh);
  return mesh;
}
function bmCone(group, r, h, seg, mat, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(new THREE.ConeGeometry(r, h, seg), mat);
  mesh.position.set(x, y, z);
  mesh.rotation.y = Math.PI / 4;
  mesh.castShadow = true;
  group.add(mesh);
  return mesh;
}
function createSmoke(x, y, z, scale = 1) {
  const smoke = new THREE.Mesh(
    new THREE.SphereGeometry(0.028 * scale, 7, 7),
    bmMat('#ffffff', { transparent: true, opacity: 0.7 })
  );
  smoke.position.set(x, y, z);
  return smoke;
}

// 商业 · 咖啡馆：玻璃橱窗 + 条纹遮阳篷 + 屋顶咖啡杯招牌
function createCafe(color, level = 1, scale = 1) {
  const group = new THREE.Group();
  const lv = Math.max(1, Math.min(4, Number(level) || 1));
  const wall = bmMat('#fff4e8');
  const trim = bmMat(color, { roughness: 0.6 });
  const glass = bmMat('#bfe0f2', { roughness: 0.25, metalness: 0.15 });
  const wood = bmMat('#8a5a3b');
  let y = 0;
  for (let i = 0; i < lv; i++) {
    const w = 0.3 - i * 0.014;
    const h = i === 0 ? 0.15 : 0.1;
    bmBox(group, w, h, w * 0.78, wall, 0, y + h / 2, 0);
    if (i === 0) {
      bmBox(group, w * 0.62, h * 0.55, 0.012, glass, 0, h * 0.55, w * 0.39 + 0.004);
      bmBox(group, 0.05, h * 0.62, 0.014, wood, w * 0.31, h * 0.31, w * 0.39 + 0.006);
    } else {
      bmBox(group, w * 0.58, 0.035, 0.012, glass, 0, y + h * 0.55, w * 0.39 + 0.004);
    }
    y += h;
  }
  // 条纹遮阳篷
  for (let i = 0; i < 3; i++) {
    const awning = bmBox(group, 0.085, 0.012, 0.08, i % 2 ? bmMat('#fdf6ea') : trim, 0, 0.155, 0.15);
    awning.rotation.x = 0.34;
    awning.position.x = -0.087 + i * 0.087;
  }
  // 屋顶咖啡杯
  bmCyl(group, 0.042, 0.032, 0.065, 10, bmMat('#ffffff', { roughness: 0.45 }), 0, y + 0.04, 0);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.025, 0.008, 6, 12), trim);
  handle.position.set(0.048, y + 0.04, 0);
  handle.castShadow = true;
  group.add(handle);
  const steam = bmCyl(group, 0.004, 0.008, 0.05, 6, bmMat('#ffffff', { transparent: true, opacity: 0.72 }), -0.014, y + 0.1, 0);
  steam.rotation.z = 0.35;
  group.scale.setScalar(scale);
  return group;
}

// 商业 · 商场：逐层玻璃带 + 入口雨棚 + 屋顶招牌
function createMall(color, level = 1, scale = 1) {
  const group = new THREE.Group();
  const lv = Math.max(1, Math.min(4, Number(level) || 1));
  const wall = bmMat('#f6f2e8');
  const trim = bmMat(color, { roughness: 0.55 });
  const glass = bmMat('#c4e6f7', { roughness: 0.22, metalness: 0.18 });
  let y = 0;
  for (let i = 0; i < lv; i++) {
    const w = 0.36 - i * 0.02;
    const h = i === 0 ? 0.12 : 0.09;
    bmBox(group, w, h, w * 0.78, wall, 0, y + h / 2, 0);
    bmBox(group, w * 0.86, h * 0.42, 0.012, glass, 0, y + h * 0.58, w * 0.39 + 0.004);
    y += h;
  }
  const canopy = bmBox(group, 0.17, 0.016, 0.07, trim, 0, 0.125, 0.185);
  canopy.rotation.x = 0.16;
  bmBox(group, 0.22, 0.05, 0.03, trim, 0, y + 0.025, 0.02);
  bmBox(group, 0.13, 0.02, 0.034, bmMat('#ffffff', { roughness: 0.5 }), 0, y + 0.03, 0.024);
  bmBox(group, 0.06, y * 0.82, 0.06, glass, 0.17, y * 0.48, 0.03);
  group.scale.setScalar(scale);
  return group;
}

// 商业 · 集市：条纹摊位，等级越高摊位越多
function createMarket(color, level = 1, scale = 1) {
  const group = new THREE.Group();
  const lv = Math.max(1, Math.min(4, Number(level) || 1));
  const trim = bmMat(color, { roughness: 0.6 });
  const white = bmMat('#fffaf0');
  const wood = bmMat('#b98a5f', { roughness: 0.9 });
  const crate = bmMat('#8f6b46', { roughness: 0.95 });
  const stalls = Math.min(3, 1 + Math.floor(lv / 2) + (lv > 1 ? 1 : 0));
  for (let s = 0; s < stalls; s++) {
    const z = (s - (stalls - 1) / 2) * 0.135;
    bmBox(group, 0.27, 0.065, 0.1, wood, 0, 0.033, z);
    for (const sx of [-1, 1]) bmBox(group, 0.014, 0.13, 0.014, wood, sx * 0.115, 0.095, z);
    for (let i = 0; i < 3; i++) {
      bmBox(group, 0.09, 0.01, 0.16, i % 2 ? white : trim, -0.09 + i * 0.09, 0.162, z);
    }
    bmBox(group, 0.05, 0.038, 0.05, crate, 0.1, 0.085, z);
    bmBox(group, 0.035, 0.028, 0.035, crate, -0.1, 0.08, z);
  }
  group.scale.setScalar(scale);
  return group;
}

// 商业 · 酒店：高层窗带 + 楼顶招牌 + 门厅
function createHotel(color, level = 1, scale = 1) {
  const group = new THREE.Group();
  const lv = Math.max(1, Math.min(4, Number(level) || 1));
  const wall = bmMat('#f5efe6');
  const trim = bmMat(color, { roughness: 0.58 });
  const glass = bmMat('#bfe0f2', { roughness: 0.24, metalness: 0.16 });
  const metal = bmMat('#a9b2bf', { metalness: 0.35, roughness: 0.45 });
  let y = 0;
  for (let i = 0; i < lv; i++) {
    const w = 0.23 - i * 0.008;
    const h = i === 0 ? 0.13 : 0.1;
    bmBox(group, w, h, w * 0.84, wall, 0, y + h / 2, 0);
    bmBox(group, w * 0.8, 0.026, 0.012, glass, 0, y + h * 0.66, w * 0.42 + 0.004);
    bmBox(group, w * 0.8, 0.026, 0.012, glass, 0, y + h * 0.28, w * 0.42 + 0.004);
    y += h;
  }
  bmBox(group, 0.16, 0.045, 0.028, trim, 0, y + 0.022, 0.01);
  bmBox(group, 0.1, 0.016, 0.03, bmMat('#ffffff', { roughness: 0.5 }), 0, y + 0.026, 0.012);
  bmCyl(group, 0.004, 0.004, 0.12, 6, metal, 0.1, y + 0.06, -0.02);
  bmBox(group, 0.1, 0.014, 0.05, trim, 0, 0.09, 0.11);
  bmBox(group, 0.06, 0.07, 0.015, glass, 0, 0.04, 0.098);
  group.scale.setScalar(scale);
  return group;
}

// 居民 · 公寓：阳台板 + 窗带，等级越高楼层越多
function createApartment(color, level = 1, scale = 1) {
  const group = new THREE.Group();
  const lv = Math.max(1, Math.min(4, Number(level) || 1));
  const wall = bmMat('#f7f3ea');
  const trim = bmMat(color, { roughness: 0.62 });
  const glass = bmMat('#c2e2f4', { roughness: 0.26, metalness: 0.12 });
  const rail = bmMat('#d9d4c8');
  let y = 0;
  for (let i = 0; i < lv; i++) {
    const w = 0.3 - i * 0.01;
    const h = i === 0 ? 0.12 : 0.09;
    bmBox(group, w, h, w * 0.72, wall, 0, y + h / 2, 0);
    bmBox(group, w * 0.62, 0.04, 0.012, glass, 0, y + h * 0.56, w * 0.36 + 0.004);
    bmBox(group, w * 0.74, 0.012, 0.05, rail, 0, y + h - 0.006, w * 0.36 + 0.025);
    y += h;
  }
  bmBox(group, 0.3, 0.014, 0.22, trim, 0, y + 0.007, 0);
  bmBox(group, 0.07, 0.075, 0.014, trim, 0, 0.037, 0.109);
  group.scale.setScalar(scale);
  return group;
}

// 居民 · 联排住宅：三户并排 + 人字屋顶
function createTownhouse(color, level = 1, scale = 1) {
  const group = new THREE.Group();
  const lv = Math.max(1, Math.min(4, Number(level) || 1));
  const walls = [bmMat('#fbf4e6'), bmMat('#f3ead8'), bmMat('#fbf4e6')];
  const trim = bmMat(color, { roughness: 0.6 });
  const glass = bmMat('#c2e2f4', { roughness: 0.26, metalness: 0.12 });
  for (let u = 0; u < 3; u++) {
    const x = (u - 1) * 0.106;
    let y = 0;
    for (let i = 0; i < lv; i++) {
      const h = i === 0 ? 0.115 : 0.085;
      bmBox(group, 0.092, h, 0.19, walls[u], x, y + h / 2, 0);
      bmBox(group, 0.05, 0.035, 0.012, glass, x, y + h * 0.58, 0.096);
      y += h;
    }
    bmCone(group, 0.075, 0.07, 4, u === 1 ? trim : bmMat(color, { roughness: 0.7 }), x, y + 0.035, 0);
  }
  bmBox(group, 0.02, 0.06, 0.02, bmMat('#9a7f68'), 0, 0.22, -0.05);
  bmBox(group, 0.07, 0.07, 0.012, trim, 0, 0.035, 0.096);
  group.scale.setScalar(scale);
  return group;
}

// 居民 · 花园洋房：主楼 + 侧翼 + 前院栅栏 + 小树
function createVilla(color, level = 1, scale = 1) {
  const group = new THREE.Group();
  const lv = Math.max(1, Math.min(4, Number(level) || 1));
  const wall = bmMat('#fff6e8');
  const trim = bmMat(color, { roughness: 0.6 });
  const glass = bmMat('#c2e2f4', { roughness: 0.26, metalness: 0.12 });
  const fence = bmMat('#e2d9c6');
  const houseH = 0.11 + (lv - 1) * 0.022;
  bmBox(group, 0.2, houseH, 0.17, wall, -0.045, houseH / 2, -0.01);
  bmCone(group, 0.13, 0.07, 4, trim, -0.045, houseH + 0.035, -0.01);
  bmBox(group, 0.055, 0.03, 0.012, glass, -0.045, houseH * 0.58, 0.076);
  bmBox(group, 0.1, 0.085, 0.14, wall, 0.135, 0.043, 0.01);
  bmCone(group, 0.075, 0.05, 4, trim, 0.135, 0.11, 0.01);
  const fw = 0.4;
  const fd = 0.36;
  bmBox(group, fw, 0.01, 0.012, fence, 0, 0.045, fd / 2);
  for (const sx of [-1, 1]) {
    bmBox(group, 0.012, 0.01, fd, fence, (sx * fw) / 2, 0.045, 0);
    bmBox(group, 0.016, 0.06, 0.016, fence, (sx * fw) / 2, 0.03, fd / 2);
  }
  const trunk = bmCyl(group, 0.008, 0.011, 0.06, 6, bmMat('#8a6a4a'), 0.17, 0.03, -0.13);
  const crown = new THREE.Mesh(new THREE.SphereGeometry(0.05, 9, 8), bmMat('#5fbf63', { roughness: 0.85, flatShading: true }));
  crown.position.set(0.17, 0.1, -0.13);
  crown.castShadow = true;
  group.add(crown);
  group.scale.setScalar(scale);
  return group;
}

// 居民 · 高层住宅：细高塔楼 + 窗带 + 楼顶设备
function createHighRise(color, level = 1, scale = 1) {
  const group = new THREE.Group();
  const lv = Math.max(1, Math.min(4, Number(level) || 1));
  const wall = bmMat('#eef2f7');
  const trim = bmMat(color, { roughness: 0.55 });
  const glass = bmMat('#9cc8e6', { roughness: 0.22, metalness: 0.2 });
  let y = 0;
  bmBox(group, 0.21, 0.09, 0.18, wall, 0, 0.045, 0);
  bmBox(group, 0.15, 0.06, 0.012, glass, 0, 0.048, 0.092);
  y = 0.09;
  for (let i = 0; i < lv; i++) {
    bmBox(group, 0.19, 0.072, 0.16, wall, 0, y + 0.036, 0);
    bmBox(group, 0.17, 0.026, 0.012, glass, 0, y + 0.04, 0.082);
    y += 0.072;
  }
  bmBox(group, 0.2, 0.012, 0.17, trim, 0, y + 0.006, 0);
  bmBox(group, 0.08, 0.045, 0.07, bmMat('#dfe5ec'), 0.03, y + 0.035, 0);
  bmCyl(group, 0.004, 0.004, 0.11, 6, bmMat('#a9b2bf', { metalness: 0.35 }), -0.04, y + 0.06, 0);
  group.scale.setScalar(scale);
  return group;
}

// 工业 · 仓库：宽扁库房 + 坡屋顶 + 卷帘门
function createWarehouse(color, level = 1, scale = 1) {
  const group = new THREE.Group();
  const lv = Math.max(1, Math.min(4, Number(level) || 1));
  const wall = bmMat('#e8ecf2');
  const trim = bmMat(color, { roughness: 0.62 });
  const doorMat = bmMat('#8f99a8', { metalness: 0.25, roughness: 0.5 });
  const h = 0.13 + (lv - 1) * 0.012;
  bmBox(group, 0.4, h, 0.28, wall, 0, h / 2, 0);
  bmCone(group, 0.26, 0.07, 4, trim, 0, h + 0.035, 0);
  bmBox(group, 0.13, 0.09, 0.014, doorMat, 0, 0.05, 0.143);
  for (let i = 0; i < 3; i++) bmBox(group, 0.13, 0.006, 0.016, bmMat('#b6bec9'), 0, 0.025 + i * 0.026, 0.15);
  bmBox(group, 0.4, 0.025, 0.05, bmMat('#c9d0d9'), 0, 0.013, 0.168);
  if (lv >= 3) bmBox(group, 0.1, 0.05, 0.12, wall, 0.16, h + 0.02, 0);
  group.scale.setScalar(scale);
  return group;
}

// 工业 · 烟囱工厂：锯齿屋顶 + 双烟囱冒烟
function createChimneyPlant(color, level = 1, scale = 1) {
  const group = new THREE.Group();
  const lv = Math.max(1, Math.min(4, Number(level) || 1));
  const wall = bmMat('#eceff4');
  const trim = bmMat(color, { roughness: 0.62 });
  const dark = bmMat('#8e97a5', { roughness: 0.7 });
  const h = 0.12 + (lv - 1) * 0.014;
  bmBox(group, 0.38, h, 0.26, wall, 0, h / 2, 0);
  bmBox(group, 0.38, 0.022, 0.27, trim, 0, h - 0.01, 0);
  for (let i = 0; i < 3; i++) {
    const saw = bmBox(group, 0.11, 0.012, 0.26, dark, -0.12 + i * 0.12, h + 0.035, 0);
    saw.rotation.z = -0.42;
  }
  const chimneys = lv >= 3 ? 2 : 1;
  for (let i = 0; i < chimneys; i++) {
    const x = 0.11 - i * 0.09;
    const ch = 0.16 + lv * 0.012;
    bmCyl(group, 0.018, 0.024, ch, 8, bmMat('#b0876a', { roughness: 0.9 }), x, h + ch / 2, -0.06);
    bmCyl(group, 0.022, 0.022, 0.02, 8, trim, x, h + ch * 0.68, -0.06);
    group.add(createSmoke(x, h + ch + 0.02, -0.06, 1 + i * 0.2));
  }
  bmBox(group, 0.1, 0.075, 0.014, bmMat('#9aa4b5', { metalness: 0.3, roughness: 0.5 }), 0, 0.037, 0.131);
  group.scale.setScalar(scale);
  return group;
}

// 工业 · 储料塔：圆柱料仓 + 锥顶 + 输送管
function createSilo(color, level = 1, scale = 1) {
  const group = new THREE.Group();
  const lv = Math.max(1, Math.min(4, Number(level) || 1));
  const trim = bmMat(color, { roughness: 0.6 });
  const shell = bmMat('#dfe6ee', { roughness: 0.55, metalness: 0.12 });
  const baseMat = bmMat('#b9c0c8');
  bmBox(group, 0.36, 0.045, 0.26, baseMat, 0, 0.022, 0);
  const count = lv >= 3 ? 3 : 2;
  const radius = 0.05;
  const height = 0.16 + lv * 0.018;
  for (let i = 0; i < count; i++) {
    const x = (i - (count - 1) / 2) * 0.105;
    bmCyl(group, radius, radius, height, 12, shell, x, 0.045 + height / 2, 0);
    bmCone(group, radius * 1.08, 0.055, 12, trim, x, 0.045 + height + 0.027, 0);
    bmCyl(group, radius + 0.004, radius + 0.004, 0.016, 12, trim, x, 0.045 + height * 0.6, 0);
  }
  bmCyl(group, 0.01, 0.01, 0.24, 6, bmMat('#9aa4b5', { metalness: 0.3 }), 0, 0.13, 0.06, Math.PI / 2);
  group.scale.setScalar(scale);
  return group;
}

// 工业 · 车间：单坡棚 + 吊车 + 水塔
function createWorkshop(color, level = 1, scale = 1) {
  const group = new THREE.Group();
  const lv = Math.max(1, Math.min(4, Number(level) || 1));
  const wall = bmMat('#eef1f5');
  const trim = bmMat(color, { roughness: 0.6 });
  const metal = bmMat('#9aa4b5', { metalness: 0.35, roughness: 0.45 });
  const h = 0.12 + (lv - 1) * 0.012;
  bmBox(group, 0.28, h, 0.21, wall, 0, h / 2, 0);
  const roof = bmBox(group, 0.32, 0.014, 0.24, trim, 0, h + 0.02, 0);
  roof.rotation.z = -0.16;
  bmBox(group, 0.08, 0.07, 0.014, bmMat('#7f8ba1', { metalness: 0.3 }), 0, 0.04, 0.108);
  bmCyl(group, 0.012, 0.014, 0.2, 8, metal, -0.12, h + 0.09, -0.05);
  bmBox(group, 0.2, 0.012, 0.012, trim, -0.03, h + 0.19, -0.05);
  bmCyl(group, 0.003, 0.003, 0.06, 6, metal, 0.06, h + 0.16, -0.05);
  bmBox(group, 0.03, 0.02, 0.02, metal, 0.06, h + 0.125, -0.05);
  bmCyl(group, 0.035, 0.035, 0.1, 10, bmMat('#cdd5df'), 0.08, h + 0.06, 0.06, Math.PI / 2);
  group.scale.setScalar(scale);
  return group;
}

// 教育 · 图书馆：台阶 + 柱廊 + 三角山花 + 穹顶
function createLibrary(color, level = 1, scale = 1) {
  const group = new THREE.Group();
  const lv = Math.max(1, Math.min(4, Number(level) || 1));
  const wall = bmMat('#f9f3e6');
  const trim = bmMat(color, { roughness: 0.6 });
  const glass = bmMat('#c2e2f4', { roughness: 0.26, metalness: 0.12 });
  const h = 0.12 + (lv - 1) * 0.014;
  bmBox(group, 0.34, h, 0.24, wall, 0, h / 2, -0.01);
  bmBox(group, 0.36, 0.014, 0.26, trim, 0, h + 0.007, -0.01);
  // 台阶
  bmBox(group, 0.28, 0.012, 0.06, bmMat('#e8dfcc'), 0, 0.006, 0.15);
  bmBox(group, 0.3, 0.012, 0.08, bmMat('#e2d8c2'), 0, 0.018, 0.14);
  // 柱廊
  for (let i = 0; i < 4; i++) {
    bmCyl(group, 0.011, 0.013, h, 8, bmMat('#fdfaf2'), -0.105 + i * 0.07, h / 2, 0.125);
  }
  bmBox(group, 0.27, 0.018, 0.05, trim, 0, h + 0.009, 0.125);
  // 山花
  bmCone(group, 0.14, 0.06, 4, trim, 0, h + 0.045, 0.01);
  if (lv >= 3) {
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.06, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      trim
    );
    dome.position.set(0, h + 0.08, 0.01);
    dome.castShadow = true;
    group.add(dome);
    bmCyl(group, 0.004, 0.004, 0.05, 6, bmMat('#d8c7a8'), 0, h + 0.15, 0.01);
  }
  bmBox(group, 0.12, 0.06, 0.012, glass, 0, 0.06, 0.112);
  group.scale.setScalar(scale);
  return group;
}

// 教育 · 实验楼：玻璃穹顶 + 天线 + 侧翼
function createLab(color, level = 1, scale = 1) {
  const group = new THREE.Group();
  const lv = Math.max(1, Math.min(4, Number(level) || 1));
  const wall = bmMat('#f2f6f4');
  const trim = bmMat(color, { roughness: 0.58 });
  const glass = bmMat('#bfe6dd', { roughness: 0.22, metalness: 0.15 });
  const h = 0.12 + (lv - 1) * 0.014;
  bmBox(group, 0.3, h, 0.22, wall, 0, h / 2, 0);
  bmBox(group, 0.22, 0.04, 0.012, glass, 0, h * 0.55, 0.112);
  if (lv >= 2) bmBox(group, 0.11, h * 0.8, 0.18, wall, 0.2, h * 0.4, 0);
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(0.065, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    bmMat('#bfe6dd', { roughness: 0.2, metalness: 0.2 })
  );
  dome.position.set(-0.02, h, 0);
  dome.castShadow = true;
  group.add(dome);
  bmCyl(group, 0.004, 0.004, 0.1, 6, bmMat('#a9b2bf', { metalness: 0.35 }), 0.08, h + 0.07, 0);
  const dish = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), trim);
  dish.rotation.x = -0.9;
  dish.position.set(0.08, h + 0.12, 0.012);
  group.add(dish);
  bmBox(group, 0.08, 0.06, 0.014, glass, 0, 0.05, 0.112);
  group.scale.setScalar(scale);
  return group;
}

// 教育 · 体育馆：桶形屋顶 + 入口 + 彩色腰线
function createGym(color, level = 1, scale = 1) {
  const group = new THREE.Group();
  const lv = Math.max(1, Math.min(4, Number(level) || 1));
  const wall = bmMat('#f5f7fa');
  const trim = bmMat(color, { roughness: 0.55 });
  const glass = bmMat('#c2e2f4', { roughness: 0.25, metalness: 0.14 });
  const h = 0.09 + (lv - 1) * 0.012;
  bmBox(group, 0.34, h, 0.26, wall, 0, h / 2, 0);
  bmCyl(group, 0.14, 0.14, 0.35, 14, trim, 0, h, 0, Math.PI / 2);
  bmBox(group, 0.34, 0.018, 0.262, bmMat('#dfe5ec'), 0, h * 0.5, 0);
  bmBox(group, 0.12, 0.07, 0.02, glass, 0, 0.045, 0.132);
  bmBox(group, 0.14, 0.014, 0.05, trim, 0, 0.088, 0.15);
  bmBox(group, 0.07, 0.028, 0.012, bmMat('#ffffff', { roughness: 0.5 }), 0, h + 0.09, 0.13);
  group.scale.setScalar(scale);
  return group;
}

// 教育 · 学院塔：钟楼 + 尖顶 + 旗帜
function createAcademyTower(color, level = 1, scale = 1) {
  const group = new THREE.Group();
  const lv = Math.max(1, Math.min(4, Number(level) || 1));
  const wall = bmMat('#fdf7ea');
  const trim = bmMat(color, { roughness: 0.6 });
  const glass = bmMat('#c2e2f4', { roughness: 0.26, metalness: 0.12 });
  bmBox(group, 0.24, 0.1, 0.21, wall, 0, 0.05, 0);
  bmBox(group, 0.12, 0.06, 0.014, glass, 0, 0.05, 0.107);
  let y = 0.1;
  for (let i = 0; i < lv; i++) {
    bmBox(group, 0.17, 0.07, 0.15, wall, 0, y + 0.035, 0);
    bmBox(group, 0.11, 0.03, 0.012, glass, 0, y + 0.04, 0.077);
    y += 0.07;
  }
  bmBox(group, 0.19, 0.014, 0.17, trim, 0, y + 0.007, 0);
  bmCyl(group, 0.028, 0.028, 0.012, 12, bmMat('#ffffff', { roughness: 0.4 }), 0, y + 0.03, 0.085, Math.PI / 2);
  bmCone(group, 0.05, 0.08, 4, trim, 0, y + 0.05, 0);
  bmCyl(group, 0.004, 0.004, 0.09, 6, bmMat('#8a6a4a'), 0.06, y + 0.1, 0);
  const flag = bmCone(group, 0.03, 0.07, 4, trim, 0.09, y + 0.13, 0);
  flag.rotation.z = -Math.PI / 2;
  group.scale.setScalar(scale);
  return group;
}

// 每类土地 5 种建筑外观，地产格按 buildingVariant 随机取一种
const BUILDING_MODELS = {
  commercial: [createShop, createCafe, createMall, createMarket, createHotel],
  residential: [createHouse, createApartment, createTownhouse, createVilla, createHighRise],
  industrial: [createFactory, createWarehouse, createChimneyPlant, createSilo, createWorkshop],
  education: [createSchool, createLibrary, createLab, createGym, createAcademyTower],
};

function createBuilding(landType, color, level = 1, scale = 1, variant = 0) {
  const list = BUILDING_MODELS[landType] || BUILDING_MODELS.residential;
  const idx = ((Number(variant) || 0) % list.length + list.length) % list.length;
  return list[idx](color, level, scale);
}

const CHARACTER_IDS = ['fox', 'panda', 'rabbit', 'tiger', 'frog', 'penguin'];

const CHARACTER_PALETTES = {
  fox: { fur: '#f4903f', belly: '#ffe7c7', dark: '#5c3a26', accent: '#e2702a', feet: '#5c3a26' },
  panda: { fur: '#f7f4ec', belly: '#ffffff', dark: '#3a3a44', accent: '#3a3a44', feet: '#3a3a44' },
  rabbit: { fur: '#fdf3f4', belly: '#ffffff', dark: '#6b5560', accent: '#ffb3c7', feet: '#ffb3c7' },
  tiger: { fur: '#ffb03e', belly: '#fff1d2', dark: '#4a3524', accent: '#f08a1e', feet: '#f08a1e' },
  frog: { fur: '#63c96f', belly: '#d9f6cd', dark: '#2f6b39', accent: '#4fae5b', feet: '#4fae5b' },
  penguin: { fur: '#3c4a64', belly: '#ffffff', dark: '#242c3d', accent: '#ff9f43', feet: '#ff9f43' },
};

const AVATAR_CHARACTER = { '🦊': 'fox', '🐼': 'panda', '🐰': 'rabbit', '🐯': 'tiger', '🐸': 'frog', '🐧': 'penguin' };

function resolveCharacterId(player) {
  if (player && CHARACTER_IDS.includes(player.character)) return player.character;
  return AVATAR_CHARACTER[player && player.avatar] || 'fox';
}

// 程序化 3D 建模：圆润的小动物身体 + 可摆动的四肢，6 个角色共用骨架、各有耳朵/尾巴/配色
export function createCharacterModel(characterId) {
  const id = CHARACTER_IDS.includes(characterId) ? characterId : 'fox';
  const palette = CHARACTER_PALETTES[id];
  const group = new THREE.Group();
  const parts = {};
  const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.82, ...extra });
  const furMat = mat(palette.fur);
  const bellyMat = mat(palette.belly, { roughness: 0.9 });
  const darkMat = mat(palette.dark);
  const accentMat = mat(palette.accent, { roughness: 0.62 });
  const feetMat = mat(palette.feet);

  function add(parent, geometry, material, x, y, z) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    parent.add(mesh);
    return mesh;
  }

  // 身体与肚皮
  const body = add(group, new THREE.CapsuleGeometry(0.15, 0.16, 6, 16), furMat, 0, 0.34, 0);
  body.scale.z = 0.88;
  const belly = add(group, new THREE.SphereGeometry(0.12, 18, 14), bellyMat, 0, 0.33, 0.085);
  belly.scale.set(0.92, 1.05, 0.5);

  // 头部
  const headPivot = new THREE.Group();
  headPivot.position.y = 0.72;
  group.add(headPivot);
  parts.head = headPivot;
  const head = add(headPivot, new THREE.SphereGeometry(0.205, 22, 18), furMat, 0, 0, 0);
  head.scale.set(1, 0.96, 0.97);

  // 口鼻
  const muzzle = add(headPivot, new THREE.SphereGeometry(0.105, 16, 12), bellyMat, 0, -0.055, 0.15);
  muzzle.scale.set(1, 0.7, 0.82);
  add(headPivot, new THREE.SphereGeometry(0.024, 10, 8), darkMat, 0, -0.02, 0.222);

  // 眼睛（熊猫先铺黑眼圈）
  if (id === 'panda') {
    for (const side of [-1, 1]) {
      const patch = add(headPivot, new THREE.SphereGeometry(0.048, 12, 10), darkMat, side * 0.082, 0.028, 0.172);
      patch.scale.set(1, 1.15, 0.55);
      add(headPivot, new THREE.SphereGeometry(0.02, 10, 8), new THREE.MeshBasicMaterial({ color: '#ffffff' }), side * 0.082, 0.03, 0.205);
    }
  } else {
    for (const side of [-1, 1]) {
      add(headPivot, new THREE.SphereGeometry(0.028, 12, 10), darkMat, side * 0.078, 0.032, 0.178);
      add(
        headPivot,
        new THREE.SphereGeometry(0.009, 8, 6),
        new THREE.MeshBasicMaterial({ color: '#ffffff' }),
        side * 0.087,
        0.043,
        0.202
      );
    }
  }

  // 耳朵 / 企鹅嘴
  if (id === 'fox') {
    for (const side of [-1, 1]) {
      const ear = add(headPivot, new THREE.ConeGeometry(0.072, 0.19, 10), furMat, side * 0.115, 0.17, -0.01);
      ear.rotation.z = -side * 0.16;
      const inner = add(headPivot, new THREE.ConeGeometry(0.04, 0.12, 8), bellyMat, side * 0.118, 0.16, 0.028);
      inner.rotation.z = -side * 0.16;
    }
  } else if (id === 'panda') {
    for (const side of [-1, 1]) add(headPivot, new THREE.SphereGeometry(0.074, 12, 10), darkMat, side * 0.132, 0.15, -0.01);
  } else if (id === 'rabbit') {
    for (const side of [-1, 1]) {
      const ear = add(headPivot, new THREE.CapsuleGeometry(0.043, 0.17, 5, 12), furMat, side * 0.078, 0.27, -0.01);
      ear.rotation.z = -side * 0.08;
      const inner = add(headPivot, new THREE.CapsuleGeometry(0.024, 0.14, 5, 10), accentMat, side * 0.084, 0.27, 0.028);
      inner.rotation.z = -side * 0.08;
    }
  } else if (id === 'tiger') {
    for (const side of [-1, 1]) {
      add(headPivot, new THREE.SphereGeometry(0.066, 12, 10), furMat, side * 0.132, 0.145, 0);
      add(headPivot, new THREE.SphereGeometry(0.036, 10, 8), bellyMat, side * 0.134, 0.15, 0.035);
    }
    for (const [x, y, z, w] of [
      [0, 0.185, 0.02, 0.16],
      [0, 0.17, -0.06, 0.12],
    ]) {
      const stripe = add(headPivot, new THREE.BoxGeometry(w, 0.016, 0.03), darkMat, x, y, z);
      stripe.scale.z = 1.4;
    }
  } else if (id === 'frog') {
    for (const side of [-1, 1]) {
      add(headPivot, new THREE.SphereGeometry(0.088, 14, 12), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.7 }), side * 0.102, 0.135, 0.062);
      add(headPivot, new THREE.SphereGeometry(0.043, 12, 10), darkMat, side * 0.102, 0.145, 0.135);
    }
    const mouth = add(headPivot, new THREE.TorusGeometry(0.085, 0.011, 6, 20, Math.PI), darkMat, 0, -0.06, 0.2);
    mouth.rotation.z = Math.PI;
  } else if (id === 'penguin') {
    const face = add(headPivot, new THREE.SphereGeometry(0.155, 16, 14), bellyMat, 0, -0.01, 0.09);
    face.scale.set(1, 0.9, 0.5);
    const beak = add(headPivot, new THREE.ConeGeometry(0.052, 0.14, 10), accentMat, 0, -0.045, 0.23);
    beak.rotation.x = Math.PI / 2;
    for (const side of [-1, 1]) {
      add(headPivot, new THREE.SphereGeometry(0.028, 12, 10), darkMat, side * 0.078, 0.032, 0.178);
    }
  }

  // 手臂（企鹅是鳍状）
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.158, 0.46, 0);
    group.add(pivot);
    const armMat = id === 'panda' || id === 'penguin' ? darkMat : furMat;
    const arm = add(pivot, new THREE.CapsuleGeometry(0.045, 0.11, 5, 12), armMat, 0, -0.078, 0);
    arm.rotation.z = -side * 0.12;
    if (id === 'penguin') arm.scale.z = 0.5;
    parts[side === -1 ? 'leftArm' : 'rightArm'] = pivot;
  }

  // 腿部与脚掌
  for (const side of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.076, 0.18, 0);
    group.add(pivot);
    const legMat = id === 'panda' || id === 'penguin' ? darkMat : furMat;
    add(pivot, new THREE.CapsuleGeometry(0.05, 0.07, 5, 12), legMat, 0, -0.065, 0);
    const foot = add(pivot, new THREE.SphereGeometry(0.06, 12, 10), feetMat, 0, -0.125, 0.035);
    foot.scale.set(1, 0.55, 1.32);
    parts[side === -1 ? 'leftLeg' : 'rightLeg'] = pivot;
  }

  // 尾巴
  const tail = new THREE.Group();
  if (id === 'fox') {
    tail.position.set(0, 0.36, -0.14);
    tail.rotation.x = -1.15;
    const cone = add(tail, new THREE.ConeGeometry(0.085, 0.3, 12), furMat, 0, 0.14, 0);
    cone.rotation.x = 0;
    add(tail, new THREE.SphereGeometry(0.048, 10, 8), bellyMat, 0, 0.29, 0);
  } else if (id === 'tiger') {
    tail.position.set(0, 0.32, -0.14);
    tail.rotation.x = -1.0;
    add(tail, new THREE.CylinderGeometry(0.026, 0.034, 0.28, 8), furMat, 0, 0.13, 0);
    add(tail, new THREE.SphereGeometry(0.034, 8, 6), darkMat, 0, 0.27, 0);
  } else if (id === 'rabbit') {
    tail.position.set(0, 0.29, -0.15);
    add(tail, new THREE.SphereGeometry(0.062, 10, 8), bellyMat, 0, 0.02, 0);
  } else if (id === 'panda') {
    tail.position.set(0, 0.29, -0.15);
    add(tail, new THREE.SphereGeometry(0.05, 10, 8), darkMat, 0, 0.02, 0);
  } else if (id === 'penguin') {
    tail.position.set(0, 0.2, -0.12);
    tail.rotation.x = -1.9;
    add(tail, new THREE.ConeGeometry(0.06, 0.15, 8), darkMat, 0, 0.05, 0);
  }
  if (tail.children.length) {
    group.add(tail);
    parts.tail = tail;
  }

  return { id, group, parts };
}

function createNameSprite(name, color) {
  const canvas = makeSpriteTexture((ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    roundedRect(ctx, 8, 8, w - 16, h - 16, 22);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 30px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const short = name.length > 6 ? `${name.slice(0, 6)}…` : name;
    ctx.fillText(short, w / 2, h / 2 + 1, w - 34);
  }, 256, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(0.92, 0.23, 1);
  return sprite;
}

const FACE_QUATERNIONS = (() => {
  const X = new THREE.Vector3(1, 0, 0);
  const Z = new THREE.Vector3(0, 0, 1);
  const q = (axis, angle) => new THREE.Quaternion().setFromAxisAngle(axis, angle);
  return {
    1: new THREE.Quaternion(),
    2: q(X, -Math.PI / 2),
    3: q(Z, Math.PI / 2),
    4: q(Z, -Math.PI / 2),
    5: q(X, Math.PI / 2),
    6: q(X, Math.PI),
  };
})();

function createDice() {
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: '#fffdf5', roughness: 0.38, metalness: 0.03 });
  const body = new THREE.Mesh(new RoundedBoxGeometry(0.62, 0.62, 0.62, 5, 0.09), bodyMat);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // 点数用贴面圆片，避免半球凸起
  const pipMat = new THREE.MeshStandardMaterial({
    color: '#33354d',
    roughness: 0.34,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const pipGeo = new THREE.CircleGeometry(0.048, 18);
  const h = 0.3125;
  const o = 0.145;
  const pip = (x, y, z, rx = 0, ry = 0) => {
    const s = new THREE.Mesh(pipGeo, pipMat);
    s.position.set(x, y, z);
    s.rotation.set(rx, ry, 0);
    group.add(s);
  };
  // 1 顶面
  pip(0, h, 0, -Math.PI / 2);
  // 6 底面（两列三点）
  for (const x of [-o, o]) for (const z of [-o, 0, o]) pip(x, -h, z, Math.PI / 2);
  // 2 前面
  pip(-o, o, h);
  pip(o, -o, h);
  // 5 后面
  for (const x of [-o, o]) for (const y of [-o, o]) pip(x, y, -h, 0, Math.PI);
  pip(0, 0, -h, 0, Math.PI);
  // 3 右面
  pip(h, -o, -o, 0, Math.PI / 2);
  pip(h, 0, 0, 0, Math.PI / 2);
  pip(h, o, o, 0, Math.PI / 2);
  // 4 左面
  for (const y of [-o, o]) for (const z of [-o, o]) pip(-h, y, z, 0, -Math.PI / 2);

  return group;
}

function createCenterLogo(textureSize = 512) {
  const canvas = makeSpriteTexture((ctx, w, h) => {
    ctx.scale(textureSize / 512, textureSize / 512);
    ctx.clearRect(0, 0, 512, 512);
    const grad = ctx.createRadialGradient(w / 2, h / 2, 30, w / 2, h / 2, w / 2);
    grad.addColorStop(0, 'rgba(255,251,235,1)');
    grad.addColorStop(0.72, 'rgba(255,243,205,0.96)');
    grad.addColorStop(1, 'rgba(255,236,182,0.65)');
    ctx.beginPath();
    ctx.arc(256, 256, 250, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#eec36b';
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#4a3f33';
    ctx.font = `900 76px ${FONT}`;
    ctx.fillText('知识大富翁', 256, 156, 452);
    ctx.fillStyle = '#b98b35';
    ctx.font = `800 26px ${FONT}`;
    ctx.fillText('B R A I N O P O L Y', 256, 214);
    const emojis = ['🔢', '📖', '🔤', '🔬'];
    ctx.font = `56px ${EMOJI_FONT}`;
    emojis.forEach((e, i) => {
      const angle = Math.PI * 0.25 + (i * Math.PI) / 2;
      ctx.fillText(e, 256 + Math.cos(angle) * 170, 256 + Math.sin(angle) * 150 + 30);
    });
    ctx.font = `800 24px ${FONT}`;
    ctx.fillStyle = '#8f7a55';
    ctx.fillText('边玩边学 · 知识变金币', 256, 411);
  }, textureSize, textureSize);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(3.55, 3.55), material);
  plane.rotation.x = -Math.PI / 2;
  return plane;
}

export function createBoardScene(container, { board = [], subjects = {} } = {}) {
  if (!container) throw new Error('缺少棋盘容器');
  const width = container.clientWidth || 800;
  const height = container.clientHeight || 600;
  const layout = boardGrid(board);
  const { n: boardSize, spacing, tileW, boardSpan, grassW, grassD, zCenter, plazaZ } = layout;
  const compactTiles = boardSize > 40;
  const labelSize = boardSize > 100 ? 160 : compactTiles ? 192 : 256;
  const boardTarget = new THREE.Vector3(0, 0.32, zCenter);
  const { centerX, centerY, cells } = layout;

  function tilePosition(i) {
    const raw = Number(i);
    const index = Number.isFinite(raw) ? ((raw % cells.length) + cells.length) % cells.length : 0;
    const cell = cells[index] || cells[0];
    return new THREE.Vector3((cell.x - centerX) * spacing, 0, (cell.y - centerY) * spacing);
  }

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, Math.max(120, boardSpan * 10));

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, boardSize > 100 ? 1.5 : 2));
  renderer.setSize(width, height);
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.domElement.className = 'board-canvas';
  container.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.enablePan = false;
  controls.minDistance = 4;
  controls.maxDistance = Math.max(30, boardSpan * 7);
  controls.minPolarAngle = 0.25;
  controls.maxPolarAngle = Math.PI / 2 - 0.18;
  controls.rotateSpeed = 0.55;
  controls.zoomSpeed = 0.8;
  controls.target.copy(boardTarget);

  let userInteracted = false;
  controls.addEventListener('start', () => {
    userInteracted = true;
  });

  // 灯光
  const hemi = new THREE.HemisphereLight(0xfff7e0, 0x7fb7e8, 1.15);
  scene.add(hemi);
  const ambient = new THREE.AmbientLight(0xffffff, 0.28);
  scene.add(ambient);
  const sun = new THREE.DirectionalLight(0xfff4d6, 2.1);
  const sunDist = Math.max(14, Math.max(grassW, grassD) * 0.95);
  sun.position.set(0.43 * sunDist, 0.73 * sunDist, 0.5 * sunDist);
  sun.castShadow = true;
  sun.shadow.mapSize.set(boardSize > 100 ? 1024 : 2048, boardSize > 100 ? 1024 : 2048);
  const shadowExtent = Math.max(9, Math.max(grassW, grassD) * 0.6);
  sun.shadow.camera.left = -shadowExtent;
  sun.shadow.camera.right = shadowExtent;
  sun.shadow.camera.top = shadowExtent;
  sun.shadow.camera.bottom = -shadowExtent;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = Math.max(40, sunDist * 3.2);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xbfe3ff, 0.55);
  fill.position.set(-0.6 * sunDist, 0.5 * sunDist, -0.45 * sunDist);
  scene.add(fill);

  createGround(scene, layout);

  // ===== 先铺公路：沥青带 + 标线 =====
  const roadGroup = new THREE.Group();
  scene.add(roadGroup);

  const asphaltItems = [];
  const paintItems = [];
  const roadAabbs = [];
  const UP = new THREE.Vector3(0, 1, 0);

  function addRoadBox(items, x, y, z, sx, sy, sz, yaw = 0, withAabb = true) {
    items.push({ x, y, z, sx, sy, sz, yaw });
    if (!withAabb) return;
    const c = Math.abs(Math.cos(yaw));
    const s = Math.abs(Math.sin(yaw));
    const hx = (c * sx + s * sz) / 2;
    const hz = (s * sx + c * sz) / 2;
    roadAabbs.push({ minX: x - hx, maxX: x + hx, minZ: z - hz, maxZ: z + hz });
  }

  function buildInstanced(geometry, material, items, { cast = false, receive = true } = {}) {
    if (!items.length) return null;
    const mesh = new THREE.InstancedMesh(geometry, material, items.length);
    const matrix = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3();
    items.forEach((it, i) => {
      pos.set(it.x, it.y, it.z);
      quat.setFromAxisAngle(UP, it.yaw || 0);
      scale.set(it.sx, it.sy, it.sz);
      matrix.compose(pos, quat, scale);
      mesh.setMatrixAt(i, matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    mesh.frustumCulled = false;
    roadGroup.add(mesh);
    return mesh;
  }

  // 公路只连接真实地块；空隙地块是路面上插进来的计步格，不额外铺路
  const pathNodes = [];
  for (let i = 0; i < boardSize; i++) {
    if (!board[i] || board[i].type !== 'gap') pathNodes.push(i);
  }
  const pathCount = pathNodes.length || boardSize;
  const pathNode = (k) =>
    pathNodes.length
      ? pathNodes[((k % pathCount) + pathCount) % pathCount]
      : ((k % boardSize) + boardSize) % boardSize;

  // 每个格子中心一块沥青路面
  for (let k = 0; k < pathCount; k++) {
    const p = tilePosition(pathNode(k));
    addRoadBox(asphaltItems, p.x, ROAD_TOP - 0.08, p.z, ROAD_WIDTH, 0.16, ROAD_WIDTH, 0);
  }

  const PAINT_INSET = ROAD_WIDTH / 2 - 0.05;
  const SIDE_DIRS = [
    { x: 1, z: 0 },
    { x: -1, z: 0 },
    { x: 0, z: 1 },
    { x: 0, z: -1 },
  ];

  // 相邻格子之间补一段沥青，并沿两侧画边线和中央虚线
  for (let k = 0; k < pathCount; k++) {
    const a = tilePosition(pathNode(k));
    const b = tilePosition(pathNode(k + 1));
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.2) continue;
    const yaw = Math.atan2(dx, dz);
    const segLen = Math.max(0.2, dist - ROAD_WIDTH + 0.02);
    const mx = (a.x + b.x) / 2;
    const mz = (a.z + b.z) / 2;
    addRoadBox(asphaltItems, mx, ROAD_TOP - 0.08, mz, ROAD_WIDTH, 0.16, segLen, yaw);
    const px = Math.cos(yaw);
    const pz = -Math.sin(yaw);
    for (const side of [-1, 1]) {
      addRoadBox(
        paintItems,
        mx + px * side * PAINT_INSET,
        ROAD_TOP + 0.004,
        mz + pz * side * PAINT_INSET,
        0.032,
        0.008,
        segLen + 0.02,
        yaw,
        false
      );
    }
    if (segLen > 0.55) {
      const dashLen = Math.min(0.26, segLen * 0.34);
      for (const k of [-0.25, 0.25]) {
        addRoadBox(
          paintItems,
          mx + (dx / dist) * k * segLen,
          ROAD_TOP + 0.004,
          mz + (dz / dist) * k * segLen,
          0.05,
          0.008,
          dashLen,
          yaw,
          false
        );
      }
    }
  }

  // 格子中心没接路的一侧补上边线，让整条公路边界连续
  for (let k = 0; k < pathCount; k++) {
    const p = tilePosition(pathNode(k));
    const prev = tilePosition(pathNode(k - 1));
    const next = tilePosition(pathNode(k + 1));
    const inD = new THREE.Vector3(p.x - prev.x, 0, p.z - prev.z);
    const outD = new THREE.Vector3(next.x - p.x, 0, next.z - p.z);
    if (inD.lengthSq() > 1e-6) inD.normalize();
    if (outD.lengthSq() > 1e-6) outD.normalize();
    for (const side of SIDE_DIRS) {
      // 上一格在 -inD 方向，下一格在 +outD 方向；这两侧都要留开口
      const connected =
        inD.dot(new THREE.Vector3(side.x, 0, side.z)) < -0.5 ||
        outD.dot(new THREE.Vector3(side.x, 0, side.z)) > 0.5;
      if (connected) continue;
      // 边线长边沿格子边缘走：局部 z 轴对准边缘切向
      const yaw = Math.atan2(-side.z, side.x);
      addRoadBox(
        paintItems,
        p.x + side.x * PAINT_INSET,
        ROAD_TOP + 0.004,
        p.z + side.z * PAINT_INSET,
        0.032,
        0.008,
        ROAD_WIDTH + 0.06,
        yaw,
        false
      );
    }
  }

  const asphaltMat = new THREE.MeshStandardMaterial({
    map: getAsphaltTexture(),
    roughness: 0.97,
    metalness: 0,
  });
  const paintMat = new THREE.MeshBasicMaterial({ color: '#f7f5ee', toneMapped: false });
  buildInstanced(new RoundedBoxGeometry(1, 1, 1, 2, 0.05), asphaltMat, asphaltItems);
  buildInstanced(new THREE.BoxGeometry(1, 1, 1), paintMat, paintItems, { receive: false });

  // ===== 再把地点卡片放到公路旁 =====
  const cardGroup = new THREE.Group();
  scene.add(cardGroup);
  const cardMeshes = [];
  const cardSpots = [];
  const placedCards = [];
  const materialCache = new Map();
  function materialFor(color, roughness) {
    const key = `${color}|${roughness}`;
    let mat = materialCache.get(key);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({ color, roughness });
      materialCache.set(key, mat);
    }
    return mat;
  }

  const plinthMat = new THREE.MeshStandardMaterial({ color: '#ded5c2', roughness: 0.9 });
  const plinthGeo = new RoundedBoxGeometry(CARD_SIZE + 0.02, 0.12, CARD_SIZE + 0.02, 2, 0.035);
  const cardBaseGeo = new RoundedBoxGeometry(CARD_SIZE + 0.01, 0.062, CARD_SIZE + 0.01, 2, 0.03);
  const cardFaceGeo = new THREE.PlaneGeometry(CARD_SIZE * 0.94, CARD_SIZE * 0.94);

  // 地产不立卡片：直接铺一块空地，用土地类型颜色的线条勾边
  const PLOT_FILL_COLOR = '#e5dcc6';
  const plotFillGeo = new THREE.PlaneGeometry(PLOT_SIZE - 0.05, PLOT_SIZE - 0.05);
  const plotEdgeGeoH = new THREE.BoxGeometry(PLOT_SIZE, 0.022, 0.026);
  const plotEdgeGeoV = new THREE.BoxGeometry(0.026, 0.022, PLOT_SIZE - 0.052);
  // 路边空隙：草坪色地块 + 虚线边，表示只算一步、不能购买
  const GAP_FILL_COLOR = '#cfe3b6';
  const GAP_EDGE_COLOR = '#7ba465';
  const gapFillGeo = new THREE.PlaneGeometry(PLOT_SIZE - 0.05, PLOT_SIZE - 0.05);
  gapFillGeo.rotateX(-Math.PI / 2);
  const gapFillItems = [];
  const gapBarItems = [];
  function addGapLot(cx, cz) {
    gapFillItems.push({ x: cx, y: PLOT_TOP + 0.003, z: cz, yaw: 0, sx: 1, sy: 1, sz: 1 });
    const far = PLOT_SIZE / 2 - 0.014;
    const shift = 0.16;
    const barScale = 0.2 / PLOT_SIZE;
    for (const zs of [-1, 1]) {
      for (const xs of [-1, 1]) {
        gapBarItems.push({
          x: cx + xs * shift,
          y: PLOT_TOP + 0.012,
          z: cz + zs * far,
          yaw: 0,
          sx: barScale,
          sy: 1.35,
          sz: 1,
        });
      }
    }
    for (const xs of [-1, 1]) {
      for (const zs of [-1, 1]) {
        gapBarItems.push({
          x: cx + xs * far,
          y: PLOT_TOP + 0.012,
          z: cz + zs * shift,
          yaw: Math.PI / 2,
          sx: barScale,
          sy: 1.35,
          sz: 1,
        });
      }
    }
  }
  const plotEdgeMats = new Map();
  function plotEdgeMat(accent) {
    let mat = plotEdgeMats.get(accent);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({ color: accent, toneMapped: false });
      plotEdgeMats.set(accent, mat);
    }
    return mat;
  }

  // OBB（卡片）与 AABB（路面）的分离轴检测
  function cardHitsRect(cx, cz, halfSize, yaw, r, margin = 0) {
    const ux = Math.cos(yaw);
    const uz = -Math.sin(yaw);
    const vx = Math.sin(yaw);
    const vz = Math.cos(yaw);
    const ex = (r.maxX - r.minX) / 2 + margin;
    const ez = (r.maxZ - r.minZ) / 2 + margin;
    const dx = cx - (r.maxX + r.minX) / 2;
    const dz = cz - (r.maxZ + r.minZ) / 2;
    const cardX = halfSize * (Math.abs(ux) + Math.abs(vx));
    if (Math.abs(dx) > ex + cardX) return false;
    const cardZ = halfSize * (Math.abs(uz) + Math.abs(vz));
    if (Math.abs(dz) > ez + cardZ) return false;
    if (Math.abs(dx * ux + dz * uz) > halfSize + ex * Math.abs(ux) + ez * Math.abs(uz)) return false;
    if (Math.abs(dx * vx + dz * vz) > halfSize + ex * Math.abs(vx) + ez * Math.abs(vz)) return false;
    return true;
  }

  function cardCandidateScore(cx, cz, yaw, roads = roadAabbs, cards = placedCards) {
    let score = 0;
    const halfSize = CARD_SIZE / 2;
    for (const r of roads) {
      if (cardHitsRect(cx, cz, halfSize, yaw, r, 0.008)) score += 100;
    }
    const hx = halfSize * (Math.abs(Math.cos(yaw)) + Math.abs(Math.sin(yaw))) + 0.02;
    for (const c of cards) {
      const ox = Math.min(cx + hx, c.maxX) - Math.max(cx - hx, c.minX);
      const oz = Math.min(cz + hx, c.maxZ) - Math.max(cz - hx, c.minZ);
      if (ox > 0 && oz > 0) score += ox * oz * 40;
    }
    return score;
  }

  // 只取格子附近的障碍物参与评分，避免大地图上每张卡都遍历整条公路
  function nearbyObstacles(px, pz) {
    const roads = roadAabbs.filter((r) => {
      const cx = (r.minX + r.maxX) / 2;
      const cz = (r.minZ + r.maxZ) / 2;
      return Math.abs(cx - px) < 3.2 && Math.abs(cz - pz) < 3.2;
    });
    const cards = placedCards.filter((c) => {
      const cx = (c.minX + c.maxX) / 2;
      const cz = (c.minZ + c.maxZ) / 2;
      return Math.abs(cx - px) < 2.6 && Math.abs(cz - pz) < 2.6;
    });
    return { roads, cards };
  }

  // 在格子四周寻找无遮挡的卡片落点；首选方向失败时沿圆周兜底
  const CARD_RADII = [CARD_OFFSET, CARD_OFFSET + 0.1, CARD_OFFSET + 0.2, CARD_OFFSET + 0.3];
  const CARD_SHIFTS = [0, 0.2, -0.2, 0.4, -0.4, 0.6, -0.6];
  function findCardSpot(pos, tangent, preferred) {
    const obstacles = nearbyObstacles(pos.x, pos.z);
    let best = null;
    let bestClear = null;
    const evaluate = (dir, basePref) => {
      for (let ri = 0; ri < CARD_RADII.length; ri += 1) {
        for (let si = 0; si < CARD_SHIFTS.length; si += 1) {
          const cx = pos.x + dir.x * CARD_RADII[ri] + tangent.x * CARD_SHIFTS[si];
          const cz = pos.z + dir.z * CARD_RADII[ri] + tangent.z * CARD_SHIFTS[si];
          const score = cardCandidateScore(cx, cz, 0, obstacles.roads, obstacles.cards);
          const pref = basePref + ri * 0.12 + Math.abs(CARD_SHIFTS[si]) * 0.25;
          const candidate = { cx, cz, nx: dir.x, nz: dir.z, score, pref };
          if (!best || score < best.score || (score === best.score && pref < best.pref)) best = candidate;
          if (score <= 0.001 && (!bestClear || pref < bestClear.pref)) bestClear = candidate;
        }
      }
    };
    preferred.forEach((dir, index) => evaluate(dir, index * 0.6));
    if (!bestClear) {
      // 密集街区兜底：沿圆周每 22.5° 找空位
      for (let a = 0; a < 16; a += 1) {
        const ang = (a / 16) * Math.PI * 2;
        evaluate({ x: Math.cos(ang), z: Math.sin(ang) }, 8 + (a % 4) * 0.4);
      }
    }
    return bestClear || best;
  }

  for (const tile of board) {
    const subject = subjects[tile.subject] || SUBJECT_FALLBACK[tile.subject] || null;
    // 地产卡按土地类型配色（商业橙 / 居民蓝 / 工业灰 / 教育绿），一眼区分地块用途
    const land = tile.type === 'property' ? landStyleOf(tile) : null;
    const accent =
      tile.type === 'event'
        ? '#f2be4a'
        : tile.type === 'bonus'
          ? '#68bb59'
          : tile.type === 'start'
            ? '#eeae2e'
            : land
              ? land.color
              : subject
                ? subject.color
                : '#b9b3a5';
    const surface =
      tile.type === 'event'
        ? '#fff6dc'
        : tile.type === 'bonus'
          ? '#eefae7'
          : tile.type === 'start'
            ? '#fff2c2'
            : land
              ? land.soft
              : subject
                ? subject.soft
                : '#f5f1e8';

    const pos = tilePosition(tile.i);
    const prevPos = tilePosition(tile.i - 1);
    const nextPos = tilePosition(tile.i + 1);
    const inD = new THREE.Vector3(pos.x - prevPos.x, 0, pos.z - prevPos.z);
    const outD = new THREE.Vector3(nextPos.x - pos.x, 0, nextPos.z - pos.z);
    if (inD.lengthSq() > 1e-6) inD.normalize();
    if (outD.lengthSq() > 1e-6) outD.normalize();
    const turn = inD.dot(outD) < 0.5;
    const tangent = inD.clone().add(outD);
    if (tangent.lengthSq() < 1e-6) tangent.copy(outD);
    if (tangent.lengthSq() < 1e-6) tangent.set(0, 0, 1);
    tangent.normalize();
    const cell = cells[tile.i] || { x: 0, y: 0 };
    const outward = new THREE.Vector3(pos.x, 0, pos.z - zCenter);

    // 卡片统一正向摆放，文字朝向默认镜头；位置在道路两侧择优
    const perpIn = new THREE.Vector3(inD.z, 0, -inD.x);
    const perpOut = new THREE.Vector3(outD.z, 0, -outD.x);
    if (perpIn.lengthSq() < 1e-6) perpIn.copy(perpOut);
    if (perpOut.lengthSq() < 1e-6) perpOut.copy(perpIn);
    const normals = [];
    const addNormal = (x, z) => {
      const len = Math.hypot(x, z);
      if (len < 1e-6) return;
      const nx = x / len;
      const nz = z / len;
      // 方向去重，允许相邻候选稍有差异
      if (normals.some((n) => n.x * nx + n.z * nz > 0.98)) return;
      normals.push({ x: nx, z: nz });
    };
    if (turn) {
      for (const dir of [perpIn, perpOut]) {
        for (const s of [1, -1]) addNormal(dir.x * s, dir.z * s);
      }
      normals.sort(
        (a, b) => b.x * outward.x + b.z * outward.z - (a.x * outward.x + a.z * outward.z)
      );
    } else {
      const prefSign = (cell.x + cell.y) % 2 === 0 ? 1 : -1;
      addNormal(perpOut.x * prefSign, perpOut.z * prefSign);
      addNormal(-perpOut.x * prefSign, -perpOut.z * prefSign);
    }
    // 随机布局里相邻格子可能互相“对脸”，补充四个基本方向作为兜底
    for (const d of SIDE_DIRS) addNormal(d.x, d.z);

    const yaw = 0;
    const best = findCardSpot(pos, tangent, normals);

    const { cx, cz, nx, nz } = best;
    cardSpots[tile.i] = { x: cx, z: cz, yaw, nx, nz, tx: tangent.x, tz: tangent.z };

    if (tile.type === 'property') {
      // 地产：不显示名称卡片，只是草坪上圈出的一块空地，边框颜色代表土地种类
      const lot = new THREE.Group();
      lot.position.set(cx, 0, cz);
      cardGroup.add(lot);

      const fill = new THREE.Mesh(
        plotFillGeo,
        new THREE.MeshBasicMaterial({ color: PLOT_FILL_COLOR, toneMapped: false })
      );
      fill.rotation.x = -Math.PI / 2;
      fill.position.y = PLOT_TOP + 0.003;
      fill.renderOrder = 1;
      lot.add(fill);

      const half = PLOT_SIZE / 2 - 0.013;
      const edgeMat = plotEdgeMat(accent);
      for (const [geo, ex, ez] of [
        [plotEdgeGeoH, 0, -half],
        [plotEdgeGeoH, 0, half],
        [plotEdgeGeoV, -half, 0],
        [plotEdgeGeoV, half, 0],
      ]) {
        const bar = new THREE.Mesh(geo, edgeMat);
        bar.position.set(ex, PLOT_TOP + 0.012, ez);
        lot.add(bar);
      }

      cardMeshes.push({
        index: tile.i,
        card: lot,
        face: null,
        base: null,
        fill,
        fillBase: PLOT_FILL_COLOR,
      });
      placedCards.push({
        minX: cx - CARD_SIZE / 2 - 0.02,
        maxX: cx + CARD_SIZE / 2 + 0.02,
        minZ: cz - CARD_SIZE / 2 - 0.02,
        maxZ: cz + CARD_SIZE / 2 + 0.02,
      });
      continue;
    }

    if (tile.type === 'gap') {
      // 空隙地块：平面草坪 + 虚线边，参与前进计步，但不能购买
      addGapLot(cx, cz);
      cardMeshes.push({ index: tile.i, card: null, face: null, base: null, fill: null });
      placedCards.push({
        minX: cx - CARD_SIZE / 2 - 0.02,
        maxX: cx + CARD_SIZE / 2 + 0.02,
        minZ: cz - CARD_SIZE / 2 - 0.02,
        maxZ: cz + CARD_SIZE / 2 + 0.02,
      });
      continue;
    }

    const card = new THREE.Group();
    card.position.set(cx, 0, cz);
    card.rotation.y = yaw;
    cardGroup.add(card);

    const plinth = new THREE.Mesh(plinthGeo, plinthMat);
    plinth.position.y = 0.18;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    card.add(plinth);

    const base = new THREE.Mesh(cardBaseGeo, materialFor(accent, 0.7));
    base.position.y = 0.27;
    base.castShadow = true;
    base.receiveShadow = true;
    card.add(base);

    const canvas = makeCardTexture(tile, accent, surface, compactTiles, labelSize);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const face = new THREE.Mesh(
      cardFaceGeo,
      new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        toneMapped: false,
      })
    );
    face.rotation.x = -Math.PI / 2;
    face.position.y = CARD_TOP + 0.003;
    face.renderOrder = 2;
    card.add(face);

    cardMeshes.push({ index: tile.i, card, face, base });
    placedCards.push({
      minX: cx - CARD_SIZE / 2 - 0.02,
      maxX: cx + CARD_SIZE / 2 + 0.02,
      minZ: cz - CARD_SIZE / 2 - 0.02,
      maxZ: cz + CARD_SIZE / 2 + 0.02,
    });
  }

  // 每格只有一块地，空隙地块也占一步，棋子正好逐块前进
  if (gapFillItems.length) {
    const gapFillMat = new THREE.MeshBasicMaterial({ color: GAP_FILL_COLOR, toneMapped: false });
    const gapEdgeMat = new THREE.MeshBasicMaterial({ color: GAP_EDGE_COLOR, toneMapped: false });
    buildInstanced(gapFillGeo, gapFillMat, gapFillItems, { receive: false });
    buildInstanced(plotEdgeGeoH, gapEdgeMat, gapBarItems, { receive: false });
  }

  const bushItems = [];
  const stoneItems = [];
  const flowerPinkItems = [];
  const flowerYellowItems = [];
  const bushGeo = new THREE.SphereGeometry(0.12, 9, 7);
  const flowerGeo = new THREE.SphereGeometry(0.085, 8, 6);
  const stoneGeo = new THREE.DodecahedronGeometry(0.085, 0);
  const greenerySpots = [];
  function greeneryFree(cx, cz, radius, obstacles) {
    if (Math.abs(cx) > grassW / 2 - 0.4) return false;
    if (Math.abs(cz - zCenter) > grassD / 2 - 0.4) return false;
    if (obstacles.roads.some((r) => cardHitsRect(cx, cz, radius, 0, r, 0.01))) return false;
    if (
      placedCards.some(
        (c) =>
          cx + radius > c.minX && cx - radius < c.maxX && cz + radius > c.minZ && cz - radius < c.maxZ
      )
    ) {
      return false;
    }
    return !greenerySpots.some((g) => Math.abs(g.x - cx) < 0.3 && Math.abs(g.z - cz) < 0.3);
  }

  function addGreenery(cx, cz, variant) {
    greenerySpots.push({ x: cx, z: cz });
    if (variant === 2) {
      stoneItems.push({ x: cx, y: PLOT_TOP + 0.035, z: cz, yaw: variant * 0.7, sx: 1, sy: 0.9, sz: 1 });
    } else if (variant === 3) {
      flowerPinkItems.push({ x: cx, y: PLOT_TOP + 0.08, z: cz, yaw: 0, sx: 1, sy: 0.8, sz: 1 });
    } else if (variant === 4) {
      flowerYellowItems.push({ x: cx, y: PLOT_TOP + 0.08, z: cz, yaw: 0, sx: 1, sy: 0.8, sz: 1 });
    } else {
      const u = 1.15 + (variant % 3) * 0.14;
      bushItems.push({ x: cx, y: PLOT_TOP + 0.075 * u, z: cz, yaw: 0, sx: u, sy: 0.78 * u, sz: u });
    }
  }

  function tryPlaceGreenery(ax, az, dirX, dirZ, tx, tz, seed) {
    const obstacles = nearbyObstacles(ax, az);
    let placed = 0;
    const shifts = seed % 2 === 0 ? [0, 0.22, -0.22, 0.44, -0.44] : [0, -0.22, 0.22, -0.44, 0.44];
    for (const shift of shifts) {
      let done = false;
      for (const radius of [0.55, 0.66, 0.78, 0.9]) {
        const cx = ax + dirX * radius + tx * shift;
        const cz = az + dirZ * radius + tz * shift;
        if (!greeneryFree(cx, cz, 0.16, obstacles)) continue;
        addGreenery(cx, cz, (seed + placed * 3) % 5);
        placed += 1;
        done = true;
        break;
      }
      if (!done && placed > 0) break;
      if (placed >= 2) break;
    }
  }

  for (let k = 0; k < pathCount; k++) {
    const a = tilePosition(pathNode(k));
    const b = tilePosition(pathNode(k + 1));
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.2) continue;
    const mx = (a.x + b.x) / 2;
    const mz = (a.z + b.z) / 2;
    const tx = dx / dist;
    const tz = dz / dist;
    const px = -tz;
    const pz = tx;
    for (const side of [-1, 1]) {
      tryPlaceGreenery(mx, mz, px * side, pz * side, tx, tz, k * 7 + (side > 0 ? 3 : 0));
    }
  }

  if (bushItems.length) {
    const bushMat = new THREE.MeshStandardMaterial({ color: '#5cbf62', roughness: 0.9, flatShading: true });
    buildInstanced(bushGeo, bushMat, bushItems);
  }
  if (flowerPinkItems.length) {
    const mat = new THREE.MeshStandardMaterial({ color: '#ff9fbe', roughness: 0.85 });
    buildInstanced(flowerGeo, mat, flowerPinkItems);
  }
  if (flowerYellowItems.length) {
    const mat = new THREE.MeshStandardMaterial({ color: '#ffd166', roughness: 0.85 });
    buildInstanced(flowerGeo, mat, flowerYellowItems);
  }
  if (stoneItems.length) {
    const stoneMat = new THREE.MeshStandardMaterial({ color: '#a9b4a3', roughness: 1, flatShading: true });
    buildInstanced(stoneGeo, stoneMat, stoneItems);
  }

  // 起点前方的品牌广场
  const logoScale = Math.min(1.15, Math.max(0.55, layout.boardW / 15));
  const logo = createCenterLogo(logoScale > 0.92 ? 768 : 512);
  logo.scale.setScalar(logoScale * 0.74);
  logo.position.set(0, 0.226, plazaZ);
  logo.renderOrder = 2;
  scene.add(logo);

  // 云朵、热气球
  const clouds = [];
  const cloudScale = Math.min(2.8, Math.max(1.1, boardSpan / 5));
  const cloudSpecs = [
    { pos: [-0.72, 0.58, -0.48], scale: 1.45, speed: 0.12 },
    { pos: [0.76, 0.68, -0.3], scale: 1.15, speed: -0.09 },
    { pos: [0.18, 0.78, -0.72], scale: 1.3, speed: 0.07 },
  ];
  for (const spec of cloudSpecs) {
    const cloud = createCloud(spec.scale * cloudScale);
    cloud.position.set(spec.pos[0] * grassW, spec.pos[1] * boardSpan, zCenter + spec.pos[2] * grassD);
    cloud.userData.base = cloud.position.clone();
    cloud.userData.speed = spec.speed;
    cloud.userData.phase = Math.random() * 10;
    clouds.push(cloud);
    scene.add(cloud);
  }

  const balloon = createBalloon();
  balloon.scale.setScalar(1.1 * Math.min(2.4, Math.max(1, boardSpan / 6)));
  balloon.position.set(0.72 * grassW, boardSpan * 0.52, zCenter - 0.55 * grassD);
  balloon.userData.baseY = balloon.position.y;
  scene.add(balloon);

  // 玩家棋子：6 个内置 3D 小动物角色
  const tokenLayer = new THREE.Group();
  scene.add(tokenLayer);
  const tokens = new Map();
  const tokenOrder = [];
  const tokenScale = Math.max(0.5, Math.min(0.72, spacing * 0.42));
  let activeKey = null;

  const activeRing = new THREE.Mesh(
    new THREE.RingGeometry(0.27 * tokenScale, 0.37 * tokenScale, 40),
    new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.95, side: THREE.DoubleSide })
  );
  activeRing.rotation.x = -Math.PI / 2;
  activeRing.position.y = BOARD_TOP + 0.015;
  activeRing.visible = false;
  scene.add(activeRing);

  function tileFacingYaw(index) {
    const a = tilePosition(index);
    const b = tilePosition((Number(index) + 1) % boardSize);
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    if (Math.abs(dx) + Math.abs(dz) < 1e-6) return 0;
    return Math.atan2(dx, dz);
  }

  function createToken(player, index) {
    const group = new THREE.Group();
    const visual = new THREE.Group();
    visual.scale.setScalar(tokenScale);
    group.add(visual);

    const model = createCharacterModel(resolveCharacterId(player));
    visual.add(model.group);

    const nameTag = createNameSprite(player.name || '玩家', player.color || '#ff7a59');
    nameTag.position.y = 1.17;
    nameTag.visible = false;
    visual.add(nameTag);

    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.17 * tokenScale, 24),
      new THREE.MeshBasicMaterial({ color: 0x2f3420, transparent: true, opacity: 0.16 })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.008;
    group.add(shadow);

    visual.rotation.y = tileFacingYaw(player.pos || 0);
    group.userData = { token: true };
    tokenLayer.add(group);
    const token = {
      key: player.key,
      index,
      group,
      visual,
      nameTag,
      parts: model.parts,
      character: model.id,
      baseY: BOARD_TOP,
      bobPhase: index * 1.7 + 0.6,
      hop: 0,
      walking: false,
      walkPhase: index * 1.3,
      targetYaw: visual.rotation.y,
      target: new THREE.Vector3(),
    };
    tokens.set(player.key, token);
    tokenOrder.push(token);
    return token;
  }

  function tokenTarget(player, index) {
    const pos = tilePosition(player.pos || 0);
    const offset = PLAYER_OFFSETS[index % PLAYER_OFFSETS.length];
    return new THREE.Vector3(pos.x + offset[0], BOARD_TOP, pos.z + offset[1]);
  }

  // 地产小房子
  const ownerLayer = new THREE.Group();
  scene.add(ownerLayer);

  function rebuildOwners(state) {
    while (ownerLayer.children.length) {
      const child = ownerLayer.children.pop();
      child.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) obj.material.dispose();
      });
    }
    if (!state) return;
    const byKey = new Map((state.players || []).map((p) => [p.key, p]));
    // 建筑与地块同大：按模型外框缩放到地块内圈，再居中落到草坪上
    const fitToPlot = (structure) => {
      structure.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(structure);
      const size = box.getSize(new THREE.Vector3());
      const footprint = Math.max(size.x, size.z);
      if (footprint > 1e-4) structure.scale.multiplyScalar(PLOT_INNER / footprint);
      structure.updateMatrixWorld(true);
      const fitted = new THREE.Box3().setFromObject(structure);
      const center = fitted.getCenter(new THREE.Vector3());
      structure.position.x -= center.x;
      structure.position.z -= center.z;
      structure.position.y -= fitted.min.y;
      const wrapper = new THREE.Group();
      wrapper.add(structure);
      return wrapper;
    };
    const placeOnPlot = (structure, spot) => {
      const wrapper = fitToPlot(structure);
      wrapper.position.set(spot.x, PLOT_TOP, spot.z);
      wrapper.rotation.y = Math.atan2(-spot.nx, -spot.nz);
      ownerLayer.add(wrapper);
    };
    for (const [indexStr, entryRaw] of Object.entries(state.ownership || {})) {
      const index = Number(indexStr);
      const tile = board[index];
      const ownerKey = typeof entryRaw === 'string' ? entryRaw : entryRaw && entryRaw.owner;
      let level = 1;
      if (typeof entryRaw === 'object' && entryRaw) {
        level = Number.isFinite(entryRaw.level) ? entryRaw.level : 1;
      }
      const owner = byKey.get(ownerKey);
      const spot = cardSpots[index];
      if (!tile || !owner || !spot) continue;
      const color = owner.color || '#ff7a59';
      // 空地是栅栏小树苗，盖房后按土地类型 + 随机外观选建筑
      const structure =
        level === 0
          ? createPlot(color)
          : createBuilding(tile.landType, color, level, 1, tile.buildingVariant);
      placeOnPlot(structure, spot);
    }
  }

  // 骰子（平时停在起点广场，掷骰时飞到当前玩家身边）
  const dice = createDice();
  const diceScale = 0.66;
  dice.scale.setScalar(diceScale);
  const DICE_TILE_Y = BOARD_TOP + 0.34 * diceScale;
  const DICE_PLAZA_Y = 0.21 + 0.34 * diceScale;
  const plazaDicePos = new THREE.Vector3(Math.min(2.3, layout.boardW * 0.3), DICE_PLAZA_Y, plazaZ);
  dice.position.copy(plazaDicePos);
  dice.rotation.y = -0.4;
  scene.add(dice);
  const diceShadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.5 * diceScale, 28),
    new THREE.MeshBasicMaterial({ color: 0x6b5a3e, transparent: true, opacity: 0.16 })
  );
  diceShadow.rotation.x = -Math.PI / 2;
  diceShadow.visible = false;
  scene.add(diceShadow);

  // 补间动画
  const tweens = [];
  function tween({ duration = 0.3, update, ease = easeOutCubic }) {
    return new Promise((resolve) => {
      tweens.push({ t: 0, duration: Math.max(0.001, duration), update, ease, resolve });
    });
  }
  function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
  function updateTweens(dt) {
    for (let i = tweens.length - 1; i >= 0; i--) {
      const tw = tweens[i];
      tw.t += dt;
      const k = Math.min(1, tw.t / tw.duration);
      tw.update(tw.ease(k), k);
      if (k >= 1) {
        tweens.splice(i, 1);
        tw.resolve();
      }
    }
  }

  // 相机位置
  let baseDistance = 16;
  function cameraDir() {
    return camera.position.clone().sub(controls.target).normalize();
  }
  function fitCamera(force = false) {
    if (userInteracted && !force) return;
    const aspect = (container.clientWidth || width) / (container.clientHeight || height);
    const vFov = THREE.MathUtils.degToRad(camera.fov);
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
    const distV = (grassD / 2 + 0.7) / Math.tan(vFov / 2);
    const distH = (grassW / 2 + 0.7) / Math.tan(hFov / 2);
    baseDistance = Math.max(distV, distH) * 1.12 + 2;
    const dir = new THREE.Vector3(0.5, 1.0, 0.86).normalize();
    camera.position.copy(boardTarget).add(dir.multiplyScalar(baseDistance));
    controls.target.copy(boardTarget);
    controls.maxDistance = Math.max(30, baseDistance * 2.1);
    controls.minDistance = Math.min(4.5, baseDistance * 0.2);
    controls.update();
  }
  fitCamera(true);

  function tweenCameraTo(target, distance, duration = 0.65) {
    const startTarget = controls.target.clone();
    const startDistance = camera.position.distanceTo(controls.target);
    const dir = cameraDir();
    return tween({
      duration,
      ease: easeInOutQuad,
      update: (k) => {
        const t = startTarget.clone().lerp(target, k);
        const d = startDistance + (distance - startDistance) * k;
        controls.target.copy(t);
        camera.position.copy(t).add(dir.clone().multiplyScalar(d));
        controls.update();
      },
    });
  }

  function focusActive() {
    const token = activeKey ? tokens.get(activeKey) : null;
    if (!token) return Promise.resolve();
    const target = token.group.position.clone();
    target.y = 0.32;
    controls.maxDistance = Math.max(36, baseDistance * 2);
    return tweenCameraTo(target, Math.max(4.8, tileW * 5.4));
  }

  // 计算能把整段移动路径都框进画面的最小距离
  function fitDistanceForPoints(points, center) {
    const dir = cameraDir();
    const saved = {
      pos: camera.position.clone(),
      quat: camera.quaternion.clone(),
      target: controls.target.clone(),
    };
    let d = Math.max(6, tileW * 6);
    const limit = Math.max(baseDistance, d);
    while (d < limit) {
      camera.position.copy(center).addScaledVector(dir, d);
      camera.lookAt(center);
      camera.updateMatrixWorld();
      const fits = points.every((p) => {
        const v = p.clone().project(camera);
        return Math.abs(v.x) <= 0.82 && Math.abs(v.y) <= 0.82 && v.z > -1 && v.z < 1;
      });
      if (fits) break;
      d += 0.5;
    }
    camera.position.copy(saved.pos);
    camera.quaternion.copy(saved.quat);
    camera.updateMatrixWorld();
    controls.target.copy(saved.target);
    controls.update();
    return Math.min(d, limit);
  }

  function fitAll() {
    fitCamera(true);
  }

  // 状态
  let latestState = null;
  let rolling = false;

  function setActive(key) {
    activeKey = key;
    const token = tokens.get(key);
    if (token) {
      activeRing.visible = true;
      activeRing.material.color.set(token.color || '#ffffff');
      activeRing.position.x = token.group.position.x;
      activeRing.position.z = token.group.position.z;
    } else {
      activeRing.visible = false;
    }
    updateNameTags();
  }

  function updateNameTags() {
    for (const token of tokens.values()) {
      token.nameTag.visible = token.key === activeKey && !(token.player && token.player.bankrupt);
    }
  }

  function updateActiveRing() {
    const token = activeKey ? tokens.get(activeKey) : null;
    if (!token) {
      activeRing.visible = false;
      return;
    }
    activeRing.visible = true;
    activeRing.position.x = token.group.position.x;
    activeRing.position.z = token.group.position.z;
    activeRing.material.color.set(token.color || '#ffffff');
  }

  function updateState(state, { instant = true } = {}) {
    latestState = state;
    if (!state || !Array.isArray(state.players)) return;

    // 创建 / 更新棋子
    state.players.forEach((player, index) => {
      let token = tokens.get(player.key);
      if (!token) token = createToken(player, index);
      token.color = player.color;
      token.player = player;
      token.index = index;
      token.group.visible = !player.bankrupt;
      const target = tokenTarget(player, index);
      token.target.copy(target);
      if (instant) {
        token.group.position.copy(target);
        token.hop = 0;
        token.targetYaw = tileFacingYaw(player.pos || 0);
        token.visual.rotation.y = token.targetYaw;
      }
    });

    // 删除不存在的棋子
    for (const [key, token] of tokens) {
      if (!state.players.some((p) => p.key === key)) {
        tokenLayer.remove(token.group);
        token.group.traverse((obj) => {
          if (obj.geometry) obj.geometry.dispose();
          if (obj.material) obj.material.dispose();
        });
        tokens.delete(key);
      }
    }

    const currentPlayer = state.players[state.current];
    if (currentPlayer && !currentPlayer.bankrupt) setActive(currentPlayer.key);
    else setActive(null);

    rebuildOwners(state);
    updateActiveRing();
  }

  // 沿格子连续行走：不再逐格起跳，而是一步一步走过去
  async function moveToken(playerKey, from, to, { stepMs = 250 } = {}) {
    const token = tokens.get(playerKey);
    if (!token) return;
    const steps = (Number(to) - Number(from) + boardSize) % boardSize;
    if (!steps) return;
    const offset = PLAYER_OFFSETS[token.index % PLAYER_OFFSETS.length];
    const points = [];
    for (let s = 1; s <= steps; s++) {
      const pos = tilePosition((Number(from) + s) % boardSize);
      points.push(new THREE.Vector3(pos.x + offset[0], BOARD_TOP, pos.z + offset[1]));
    }
    const segments = [];
    let total = 0;
    let cursor = token.group.position.clone();
    for (const point of points) {
      const len = cursor.distanceTo(point);
      segments.push({ from: cursor.clone(), to: point.clone(), len });
      total += len;
      cursor = point.clone();
    }
    token.target.copy(points[points.length - 1]);
    token.walking = true;
    const duration = Math.max(0.001, (steps * stepMs) / 1000);
    await tween({
      duration,
      ease: (k) => k,
      update: (k) => {
        let remain = k * total;
        let chosen = segments[segments.length - 1];
        for (let i = 0; i < segments.length; i++) {
          const seg = segments[i];
          if (remain <= seg.len || i === segments.length - 1) {
            chosen = seg;
            break;
          }
          remain -= seg.len;
        }
        const t = chosen.len > 1e-6 ? Math.min(1, remain / chosen.len) : 1;
        token.group.position.lerpVectors(chosen.from, chosen.to, t);
        const dx = chosen.to.x - chosen.from.x;
        const dz = chosen.to.z - chosen.from.z;
        if (Math.abs(dx) + Math.abs(dz) > 1e-6) token.targetYaw = Math.atan2(dx, dz);
        updateActiveRing();
      },
    });
    token.walking = false;
    token.group.position.copy(token.target);
    updateActiveRing();
    // 到达目标格后，镜头缓慢平移到棋子位置
    const focusTarget = token.target.clone();
    focusTarget.y = 0.32;
    const distance = camera.position.distanceTo(controls.target);
    await tweenCameraTo(focusTarget, distance, 1.15);
  }

  async function rollDice(value, playerKey, fromIndex, toIndex) {
    if (rolling) return;
    rolling = true;
    const token = tokens.get(playerKey) || (activeKey ? tokens.get(activeKey) : null);
    const spot = plazaDicePos.clone();
    if (token) {
      setActive(token.key);
      const currentIndex = token.player ? token.player.pos || 0 : token.index;
      const anchor = Number.isFinite(Number(fromIndex)) ? Number(fromIndex) : currentIndex;
      const here = tilePosition(anchor);
      const behind = tilePosition(anchor - 1);
      const dir = here.clone().sub(behind);
      if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1);
      dir.normalize();
      // 骰子落在玩家身后的路面上，不会挡住前进方向
      spot.copy(token.group.position).addScaledVector(dir, Math.max(0.46, spacing * 0.34));
      spot.y = DICE_TILE_Y;
      diceShadow.visible = true;
      diceShadow.position.set(spot.x, BOARD_TOP + 0.006, spot.z);
      // 镜头框住整段移动路径，跳动过程中保持不动
      const pathPoints = [];
      if (Number.isFinite(Number(fromIndex)) && Number.isFinite(Number(toIndex))) {
        const steps = (Number(toIndex) - Number(fromIndex) + boardSize) % boardSize;
        for (let s = 0; s <= steps; s++) {
          pathPoints.push(tilePosition((Number(fromIndex) + s) % boardSize).setY(BOARD_TOP));
        }
      }
      if (!pathPoints.length) pathPoints.push(token.group.position.clone().setY(BOARD_TOP));
      const focusTarget = pathPoints
        .reduce((acc, p) => acc.add(p), new THREE.Vector3())
        .divideScalar(pathPoints.length);
      controls.maxDistance = Math.max(36, baseDistance * 2);
      await tweenCameraTo(focusTarget, fitDistanceForPoints(pathPoints, focusTarget), 0.5);
    }

    const travelFrom = dice.position.clone();
    await tween({
      duration: 0.24,
      ease: easeOutCubic,
      update: (k) => dice.position.lerpVectors(travelFrom, spot, k),
    });

    const target = FACE_QUATERNIONS[value] || FACE_QUATERNIONS[1];
    const startEuler = new THREE.Euler(0.2, -0.4, 0);
    const spins = 3 + Math.floor(Math.random() * 2);
    await tween({
      duration: 0.75,
      ease: (k) => k,
      update: (k) => {
        dice.position.y = spot.y + Math.abs(Math.sin(k * Math.PI * 3.5)) * 0.42;
        dice.position.x = spot.x + Math.sin(k * Math.PI * 2) * 0.08;
        dice.position.z = spot.z;
        dice.quaternion.setFromEuler(
          new THREE.Euler(
            startEuler.x + k * Math.PI * 2 * spins,
            startEuler.y + k * Math.PI * 2 * (spins + 1),
            k * Math.PI * 1.5
          )
        );
      },
    });
    const from = dice.quaternion.clone();
    await tween({
      duration: 0.36,
      ease: easeOutBack,
      update: (k) => {
        dice.quaternion.slerpQuaternions(from, target, Math.min(1, k));
        dice.position.y = spot.y + Math.sin(Math.min(1, k) * Math.PI) * 0.1;
        dice.position.x = spot.x;
        dice.position.z = spot.z;
      },
    });
    dice.quaternion.copy(target);
    dice.position.copy(spot);
    if (token) {
      await delay(200);
      const travelBack = dice.position.clone();
      const backQuat = dice.quaternion.clone();
      const homeQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -0.4, 0));
      await tween({
        duration: 0.5,
        ease: easeInOutQuad,
        update: (k) => {
          dice.position.lerpVectors(travelBack, plazaDicePos, k);
          dice.quaternion.slerpQuaternions(backQuat, homeQuat, k);
        },
      });
      diceShadow.visible = false;
    }
    rolling = false;
  }

  function celebrate() {
    const list = [...tokens.values()];
    list.forEach((token, i) => {
      const startY = token.hop;
      tween({
        duration: 0.55,
        ease: easeOutCubic,
        update: (k) => {
          token.hop = Math.sin(k * Math.PI * 2) * 0.26 * (1 - k * 0.4) + startY * (1 - k);
        },
      }).then(() => {
        token.hop = 0;
      });
    });
  }

  function highlightTile(index) {
    const card = cardMeshes[index];
    if (!card) return;
    const face = card.face || card.fill;
    if (!face) return;
    face.material.color.set('#ffd166');
    setTimeout(() => {
      face.material.color.set(card.fillBase || '#ffffff');
    }, 900);
  }

  // 渲染循环
  let raf = 0;
  let last = performance.now();
  const clock = { t: 0 };
  function animate(now) {
    raf = requestAnimationFrame(animate);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    clock.t += dt;
    updateTweens(dt);
    controls.update();

    if (document.hidden) {
      last = now;
      return;
    }

    for (const token of tokens.values()) {
      if (token.walking) token.walkPhase += dt * 14;
      const swing = token.walking ? Math.sin(token.walkPhase) * 0.72 : 0;
      const idle = Math.sin(clock.t * 1.6 + token.bobPhase);
      if (token.parts) {
        token.parts.leftLeg.rotation.x = token.walking ? swing : idle * 0.04;
        token.parts.rightLeg.rotation.x = token.walking ? -swing : -idle * 0.04;
        token.parts.leftArm.rotation.x = token.walking ? -swing * 0.62 : idle * 0.05;
        token.parts.rightArm.rotation.x = token.walking ? swing * 0.62 : -idle * 0.05;
        if (token.parts.head) token.parts.head.rotation.z = token.walking ? Math.sin(token.walkPhase) * 0.055 : idle * 0.02;
        if (token.parts.tail) token.parts.tail.rotation.y = Math.sin(clock.t * 2.6 + token.bobPhase) * (token.walking ? 0.45 : 0.16);
      }
      const bob = token.walking
        ? Math.abs(Math.sin(token.walkPhase * 2)) * 0.035
        : Math.sin(clock.t * 2.2 + token.bobPhase) * 0.012;
      token.visual.position.y = bob + token.hop;
      const delta = shortestAngle(token.visual.rotation.y, token.targetYaw);
      if (Math.abs(delta) > 1e-4) token.visual.rotation.y += delta * Math.min(1, dt * 11);
    }

    if (activeRing.visible) {
      const pulse = 1 + Math.sin(clock.t * 4.2) * 0.07;
      activeRing.scale.setScalar(pulse);
      activeRing.rotation.z += dt * 0.5;
    }

    diceShadow.scale.setScalar(rolling ? 1 + Math.sin(clock.t * 14) * 0.12 : 1);

    clouds.forEach((cloud) => {
      cloud.position.x = cloud.userData.base.x + Math.sin(clock.t * 0.12 + cloud.userData.phase) * 0.5;
      cloud.position.y = cloud.userData.base.y + Math.sin(clock.t * 0.35 + cloud.userData.phase) * 0.08;
    });
    balloon.position.y = balloon.userData.baseY + Math.sin(clock.t * 0.7) * 0.16;
    balloon.rotation.y = Math.sin(clock.t * 0.25) * 0.12;

    renderer.render(scene, camera);
  }
  raf = requestAnimationFrame(animate);

  const resizeObserver = new ResizeObserver(() => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    fitCamera();
  });
  resizeObserver.observe(container);

  function dispose() {
    cancelAnimationFrame(raf);
    resizeObserver.disconnect();
    controls.dispose();
    scene.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of mats) {
          if (mat.map) mat.map.dispose();
          mat.dispose();
        }
      }
    });
    renderer.dispose();
    renderer.domElement.remove();
  }

  return {
    updateState,
    moveToken,
    rollDice,
    celebrate,
    highlightTile,
    setActive,
    focusActive,
    fitAll,
    resize: () => {
      resizeObserver.disconnect();
      resizeObserver.observe(container);
    },
    dispose,
    get state() {
      return latestState;
    },
    delay,
    _tween: tween,
    renderer,
  };
}
