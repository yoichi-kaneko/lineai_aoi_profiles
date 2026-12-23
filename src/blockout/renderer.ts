import type { Triangle } from "./mesh";
import { type Vec3, cross, dot, normalize, sub } from "./vec";

/** 下描きの大きさ（px）。`src/openai/generate_image.ts` の生成画像と同じにする */
export const FRAME_WIDTH = 1536;
export const FRAME_HEIGHT = 1024;
/** 本番品質で、縦横それぞれ何倍に描いてから縮小するか */
export const SUPERSAMPLE = 2;

export interface Camera {
  pos: Vec3;
  /** 注視点 */
  look: Vec3;
  /** 縦方向の画角（度） */
  fov: number;
}

export interface Frame {
  width: number;
  height: number;
  /** RGBA。ブラウザの ImageData と sharp の raw 入力の両方へ、そのまま渡せる */
  data: Uint8ClampedArray<ArrayBuffer>;
}

export interface FrameSize {
  width: number;
  height: number;
  supersample?: number;
}

/** これより手前にある部分は切り取る（m） */
const NEAR = 0.05;
/** 重なった面のちらつきを防ぐため、これより僅差の奥行きは先に描いた面を残す */
const DEPTH_TOLERANCE = 1e-5;
const BACKGROUND = 235;
const OUTLINE = 45;
const LIGHT = normalize([0.35, 0.85, 0.5]);
const AMBIENT = 0.55;

interface CameraBasis {
  right: Vec3;
  up: Vec3;
  forward: Vec3;
}

/** カメラの向きを表す3本の軸を求める。真上・真下を向くときは、奥（-z）が画面の上に来る */
export function cameraBasis(camera: Camera): CameraBasis {
  const forward = normalize(sub(camera.look, camera.pos));
  const isVertical = Math.hypot(forward[0], forward[2]) < 1e-6;
  const reference: Vec3 = isVertical ? [0, 0, forward[1] < 0 ? -1 : 1] : [0, 1, 0];
  const right = normalize(cross(forward, reference));
  return { right, up: cross(right, forward), forward };
}

/** 画面上の点。w は奥行きの逆数で、大きいほど手前にある */
interface ScreenPoint {
  x: number;
  y: number;
  w: number;
}

/** カメラから見た座標（右・上・奥）の多角形を、手前の面で切り取る */
function clipNear(points: readonly Vec3[]): Vec3[] {
  const clipped: Vec3[] = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const isInside = a[2] > NEAR;
    if (isInside) clipped.push(a);
    if (isInside !== b[2] > NEAR) {
      const t = (NEAR - a[2]) / (b[2] - a[2]);
      clipped.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, NEAR]);
    }
  }
  return clipped;
}

/** 三角形の並びを1枚の画像に描く。Node.js とブラウザのどちらでも同じ画素になる */
export function renderFrame(
  triangles: readonly Triangle[],
  camera: Camera,
  { width, height, supersample = 1 }: FrameSize,
): Frame {
  const w = width * supersample;
  const h = height * supersample;
  const depth = new Float32Array(w * h);
  const faces = new Int32Array(w * h);
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = data[i + 1] = data[i + 2] = BACKGROUND;
    data[i + 3] = 255;
  }

  const { right, up, forward } = cameraBasis(camera);
  const focal = h / 2 / Math.tan((camera.fov * Math.PI) / 360);
  const toView = (point: Vec3): Vec3 => {
    const d = sub(point, camera.pos);
    return [dot(d, right), dot(d, up), dot(d, forward)];
  };
  const toScreen = ([x, y, z]: Vec3): ScreenPoint => ({
    x: w / 2 + (x * focal) / z,
    y: h / 2 - (y * focal) / z,
    w: 1 / z,
  });

  const fill = (
    a: ScreenPoint,
    b: ScreenPoint,
    c: ScreenPoint,
    color: readonly number[],
    faceId: number,
  ): void => {
    const area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    if (Math.abs(area) < 1e-6) return;
    const x0 = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x)));
    const x1 = Math.min(w - 1, Math.ceil(Math.max(a.x, b.x, c.x)));
    const y0 = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y)));
    const y1 = Math.min(h - 1, Math.ceil(Math.max(a.y, b.y, c.y)));
    // b と c の重みは、x・y のどちらにも一定の割合で変わる
    const bStepX = (c.y - a.y) / area;
    const bStepY = -(c.x - a.x) / area;
    const cStepX = -(b.y - a.y) / area;
    const cStepY = (b.x - a.x) / area;
    for (let y = y0; y <= y1; y++) {
      const dx = x0 + 0.5 - a.x;
      const dy = y + 0.5 - a.y;
      const bStart = dx * bStepX + dy * bStepY;
      const cStart = dx * cStepX + dy * cStepY;
      for (let x = x0; x <= x1; x++) {
        const wb = bStart + (x - x0) * bStepX;
        const wc = cStart + (x - x0) * cStepX;
        const wa = 1 - wb - wc;
        if (wa < 0 || wb < 0 || wc < 0) continue;
        const near = wa * a.w + wb * b.w + wc * c.w;
        const i = y * w + x;
        if (near <= depth[i] * (1 + DEPTH_TOLERANCE)) continue;
        depth[i] = near;
        faces[i] = faceId;
        data[i * 4] = color[0];
        data[i * 4 + 1] = color[1];
        data[i * 4 + 2] = color[2];
      }
    }
  };

  for (const { points, normal, color, faceId, facade } of triangles) {
    if (dot(normal, sub(camera.pos, points[0])) <= 0) continue;
    if (facade && dot(facade.normal, sub(camera.pos, facade.point)) <= 0) continue;
    const polygon = clipNear(points.map(toView)).map(toScreen);
    if (polygon.length < 3) continue;
    const brightness = AMBIENT + (1 - AMBIENT) * Math.max(0, dot(normal, LIGHT));
    const shaded = color.map((value) => value * brightness + 12);
    for (let i = 1; i < polygon.length - 1; i++) {
      fill(polygon[0], polygon[i], polygon[i + 1], shaded, faceId);
    }
  }

  // 面の境目に輪郭線を引く
  for (let y = 0; y < h - supersample; y++) {
    for (let x = 0; x < w - supersample; x++) {
      const i = y * w + x;
      if (faces[i] !== faces[i + supersample] || faces[i] !== faces[i + supersample * w]) {
        data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = OUTLINE;
      }
    }
  }

  const drawn: Frame = { width: w, height: h, data };
  return supersample > 1 ? shrink(drawn, supersample) : drawn;
}

/** 縦横 `factor` 画素ずつを平均して縮小する */
function shrink(frame: Frame, factor: number): Frame {
  const width = frame.width / factor;
  const height = frame.height / factor;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let j = 0; j < factor; j++) {
        for (let i = 0; i < factor; i++) {
          const source = ((y * factor + j) * frame.width + x * factor + i) * 4;
          r += frame.data[source];
          g += frame.data[source + 1];
          b += frame.data[source + 2];
        }
      }
      const target = (y * width + x) * 4;
      const count = factor * factor;
      data[target] = r / count;
      data[target + 1] = g / count;
      data[target + 2] = b / count;
      data[target + 3] = 255;
    }
  }
  return { width, height, data };
}
