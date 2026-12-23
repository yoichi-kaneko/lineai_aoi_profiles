import type { Camera } from "../../src/blockout/renderer";
import { parseCamera } from "../../src/blockout/schema";
import { type Vec3, add, length, sub } from "../../src/blockout/vec";

/** 真上・真下の手前で止める角度（度）。越えると画面の上下が入れ替わる */
const MAX_PITCH = 89;
const MIN_DISTANCE = 0.3;
const MAX_DISTANCE = 40;
/** 視点と注視点がこれより近いときは、丸めると向きが大きく変わる（m） */
const MIN_ROUNDED_DISTANCE = 0.01;

const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;
const toDegrees = (radians: number): number => (radians * 180) / Math.PI;
const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** 注視点から見たカメラの位置を、水平の向き・仰角（度）と距離で表す */
function toOrbit(camera: Camera): { yaw: number; pitch: number; distance: number } {
  const offset = sub(camera.pos, camera.look);
  const distance = length(offset);
  return {
    yaw: toDegrees(Math.atan2(offset[0], offset[2])),
    pitch: toDegrees(Math.asin(clamp(offset[1] / distance, -1, 1))),
    distance,
  };
}

function fromOrbit(look: Vec3, yaw: number, pitch: number, distance: number): Vec3 {
  const flat = distance * Math.cos(toRadians(pitch));
  return add(look, [
    flat * Math.sin(toRadians(yaw)),
    distance * Math.sin(toRadians(pitch)),
    flat * Math.cos(toRadians(yaw)),
  ]);
}

/** 注視点を中心に、カメラを水平・上下へ回す（度） */
export function orbit(camera: Camera, yawDelta: number, pitchDelta: number): Camera {
  const { yaw, pitch, distance } = toOrbit(camera);
  const nextPitch = clamp(pitch + pitchDelta, -MAX_PITCH, MAX_PITCH);
  return { ...camera, pos: fromOrbit(camera.look, yaw + yawDelta, nextPitch, distance) };
}

/** 注視点までの距離を `factor` 倍にする */
export function dolly(camera: Camera, factor: number): Camera {
  const { yaw, pitch, distance } = toOrbit(camera);
  const nextDistance = clamp(distance * factor, MIN_DISTANCE, MAX_DISTANCE);
  return { ...camera, pos: fromOrbit(camera.look, yaw, pitch, nextDistance) };
}

/** 向きを変えずに、画面の右・上・奥へ平行移動する（m）。奥は、床に沿った方向を指す */
export function move(camera: Camera, right: number, rise: number, ahead: number): Camera {
  const yaw = toRadians(toOrbit(camera).yaw);
  const shift: Vec3 = [
    right * Math.cos(yaw) - ahead * Math.sin(yaw),
    rise,
    -right * Math.sin(yaw) - ahead * Math.cos(yaw),
  ];
  return { ...camera, pos: add(camera.pos, shift), look: add(camera.look, shift) };
}

// 0 を足して、-0 を 0 にそろえる
const roundPoint = ([x, y, z]: Vec3): Vec3 => {
  const round = (value: number): number => Math.round(value * 1000) / 1000 + 0;
  return [round(x), round(y), round(z)];
};

/** 位置を 1mm 単位に丸める。コピーする値と画面の絵を一致させるため、最終の描画にも使う */
export function roundCamera(camera: Camera): Camera {
  const { pos, look, fov } = camera;
  if (length(sub(pos, look)) < MIN_ROUNDED_DISTANCE) return camera;
  return { pos: roundPoint(pos), look: roundPoint(look), fov };
}

/** コピーした設定を、CLI がそのまま受け付けるか */
export function isUsableCamera(camera: Camera): boolean {
  try {
    parseCamera(roundCamera(camera));
    return true;
  } catch {
    return false;
  }
}

/** 場面の JSON の `camera` へそのまま貼れる文字列にする */
export function toCameraJson(camera: Camera): string {
  const { pos, look, fov } = roundCamera(camera);
  return `{\n  "pos": [${pos.join(", ")}],\n  "look": [${look.join(", ")}],\n  "fov": ${fov}\n}`;
}
