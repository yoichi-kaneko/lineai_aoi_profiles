/** 3次元のベクトル。単位はメートルで、x が右、y が上、z が手前 */
export type Vec3 = readonly [number, number, number];

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const length = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const normalize = (a: Vec3): Vec3 => scale(a, 1 / (length(a) || 1));

/** 水平の向き（度）を単位ベクトルにする。0 は手前（+z）、90 は右（+x）を向く */
export function directionOf(yaw: number): Vec3 {
  const radians = (yaw * Math.PI) / 180;
  return [Math.sin(radians), 0, Math.cos(radians)];
}

/** 水平の向き（度）に対して、右手の法則で横方向に当たる単位ベクトル。yaw が 0 なら +x */
export function sideOf(yaw: number): Vec3 {
  const forward = directionOf(yaw);
  return [forward[2], 0, -forward[0]];
}
