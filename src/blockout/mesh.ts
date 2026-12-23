import {
  type Vec3,
  add,
  cross,
  directionOf,
  length,
  normalize,
  scale,
  sideOf,
  sub,
} from "./vec";

export type Rgb = readonly [number, number, number];

/** 壁や窓が貼り付く面。カメラがこの面の裏側へ回ったら、貼り付いた形ごと描かない */
export interface Facade {
  point: Vec3;
  normal: Vec3;
}

export interface Triangle {
  /** 表から見て反時計回りに並べる */
  points: readonly [Vec3, Vec3, Vec3];
  normal: Vec3;
  color: Rgb;
  /** 輪郭線を引く単位。値が変わる境目に線が入る */
  faceId: number;
  facade?: Facade;
}

/** 面積がこれ以下の三角形は捨てる（球の極など、つぶれた四角形から生じる） */
const MIN_DOUBLE_AREA = 1e-12;

/** `#rrggbb` を 0〜255 の3値にする */
export function parseColor(color: string): Rgb {
  return [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)) as unknown as Rgb;
}

/** 基本の形を三角形に分けて溜める。どの形も、面の表が外側を向くように並べる */
export class MeshBuilder {
  readonly triangles: Triangle[] = [];
  private lastFaceId = 0;
  private facade: Facade | undefined;

  newFace(): number {
    this.lastFaceId += 1;
    return this.lastFaceId;
  }

  /** `build` の中で足した形を、`facade` の裏側からは見えないものとして扱う */
  withFacade(facade: Facade, build: () => void): void {
    const outer = this.facade;
    this.facade = facade;
    try {
      build();
    } finally {
      this.facade = outer;
    }
  }

  private triangle(a: Vec3, b: Vec3, c: Vec3, normal: Vec3, color: Rgb, faceId: number): void {
    if (length(cross(sub(b, a), sub(c, a))) <= MIN_DOUBLE_AREA) return;
    this.triangles.push({ points: [a, b, c], normal, color, faceId, facade: this.facade });
  }

  /** 四角形。a→b→c→d は、表から見て反時計回りに渡す */
  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, color: string, faceId = this.newFace()): void {
    const rgb = parseColor(color);
    const normal = normalize(cross(sub(c, a), sub(d, b)));
    this.triangle(a, b, c, normal, rgb, faceId);
    this.triangle(a, c, d, normal, rgb, faceId);
  }

  /** 直方体。`at` は底面の中心、`size` は [幅, 高さ, 奥行き] */
  box(at: Vec3, size: Vec3, color: string, yaw = 0): void {
    const forward = directionOf(yaw);
    const side = sideOf(yaw);
    const corner = (i: number, j: number, k: number): Vec3 =>
      add(
        add(add(at, scale(side, (i * size[0]) / 2)), [0, j * size[1], 0]),
        scale(forward, (k * size[2]) / 2),
      );
    this.quad(corner(-1, 0, 1), corner(1, 0, 1), corner(1, 1, 1), corner(-1, 1, 1), color);
    this.quad(corner(1, 0, -1), corner(-1, 0, -1), corner(-1, 1, -1), corner(1, 1, -1), color);
    this.quad(corner(1, 0, 1), corner(1, 0, -1), corner(1, 1, -1), corner(1, 1, 1), color);
    this.quad(corner(-1, 0, -1), corner(-1, 0, 1), corner(-1, 1, 1), corner(-1, 1, -1), color);
    this.quad(corner(-1, 1, 1), corner(1, 1, 1), corner(1, 1, -1), corner(-1, 1, -1), color);
    this.quad(corner(-1, 0, -1), corner(1, 0, -1), corner(1, 0, 1), corner(-1, 0, 1), color);
  }

  /** 円柱・円錐台。`from` と `to` を結ぶ軸の両端の半径を指定する */
  tube(
    from: Vec3,
    to: Vec3,
    fromRadius: number,
    toRadius: number,
    color: string,
    { caps = true, segments = 24 }: { caps?: boolean; segments?: number } = {},
  ): void {
    const axis = normalize(sub(to, from));
    const u = normalize(cross(axis, Math.abs(axis[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
    const v = cross(axis, u);
    const rgb = parseColor(color);
    const sideFace = this.newFace();
    const fromFace = this.newFace();
    const toFace = this.newFace();
    const rim = (center: Vec3, radius: number, step: number): Vec3 => {
      const angle = (step / segments) * 2 * Math.PI;
      return add(
        center,
        add(scale(u, radius * Math.cos(angle)), scale(v, radius * Math.sin(angle))),
      );
    };
    for (let i = 0; i < segments; i++) {
      const a = rim(from, fromRadius, i);
      const b = rim(from, fromRadius, i + 1);
      const c = rim(to, toRadius, i + 1);
      const d = rim(to, toRadius, i);
      this.quad(a, b, c, d, color, sideFace);
      if (caps) {
        this.triangle(from, b, a, scale(axis, -1), rgb, fromFace);
        this.triangle(to, d, c, axis, rgb, toFace);
      }
    }
  }

  ball(center: Vec3, radius: number, color: string, segments = 18): void {
    const faceId = this.newFace();
    const at = (i: number, j: number): Vec3 => {
      const theta = (i / segments) * Math.PI;
      const phi = (j / segments) * 2 * Math.PI;
      return add(center, [
        radius * Math.sin(theta) * Math.cos(phi),
        radius * Math.cos(theta),
        radius * Math.sin(theta) * Math.sin(phi),
      ]);
    };
    for (let i = 0; i < segments; i++) {
      for (let j = 0; j < segments; j++) {
        this.quad(at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j), color, faceId);
      }
    }
  }

  /** 両端を丸めた棒（人形の手足や胴） */
  limb(from: Vec3, to: Vec3, radius: number, color: string): void {
    this.tube(from, to, radius, radius, color, { caps: false, segments: 16 });
    this.ball(from, radius, color, 12);
    this.ball(to, radius, color, 12);
  }
}
