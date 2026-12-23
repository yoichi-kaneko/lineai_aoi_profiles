import { describe, expect, it } from "vitest";
import { MeshBuilder, type Triangle } from "../../src/blockout/mesh";
import { type Camera, type Frame, cameraBasis, renderFrame } from "../../src/blockout/renderer";

const SIZE = { width: 90, height: 60 };
const BACKGROUND = [235, 235, 235];
/** 原点を、手前 5m の同じ高さから見る */
const FRONT: Camera = { pos: [0, 0, 5], look: [0, 0, 0], fov: 60 };

function build(run: (mesh: MeshBuilder) => void): Triangle[] {
  const mesh = new MeshBuilder();
  run(mesh);
  return mesh.triangles;
}

const pixel = ({ data, width }: Frame, x: number, y: number): number[] =>
  Array.from(data.slice((y * width + x) * 4, (y * width + x) * 4 + 3));

/** 最も強い色の成分（0=赤、1=緑、2=青）。背景のような無彩色には、最も強い成分が無い */
const dominant = (rgb: number[]): number | undefined => {
  const strongest = [0, 1, 2].filter((channel) => rgb[channel] === Math.max(...rgb));
  return strongest.length === 1 ? strongest[0] : undefined;
};

describe("renderFrame", () => {
  it("何も無い所は背景色で、不透明にする", () => {
    const frame = renderFrame([], FRONT, SIZE);
    expect(frame.data).toHaveLength(SIZE.width * SIZE.height * 4);
    expect(pixel(frame, 10, 10)).toEqual(BACKGROUND);
    expect(frame.data[3]).toBe(255);
  });

  it("縦方向の画角どおりの位置に描き、x は右、y は上へ向かう", () => {
    // 距離 5m・画角 60 度では、画面の上端が 5 * tan(30°) ≒ 2.89m に当たる
    const frame = renderFrame(
      build((m) => {
        m.box([1.5, -0.4, 0], [0.8, 0.8, 0.1], "#ff0000");
        m.box([0, 1.1, 0], [0.8, 0.8, 0.1], "#0000ff");
      }),
      FRONT,
      SIZE,
    );
    const pixelsPerMeter = SIZE.height / 2 / (5 * Math.tan(Math.PI / 6));
    expect(dominant(pixel(frame, Math.round(45 + 1.5 * pixelsPerMeter), 30))).toBe(0);
    expect(dominant(pixel(frame, 45, Math.round(30 - 1.5 * pixelsPerMeter)))).toBe(2);
    expect(pixel(frame, 45, 30)).toEqual(BACKGROUND);
  });

  it("描く順番によらず、手前の形が奥の形を隠す", () => {
    const near = (m: MeshBuilder) => m.box([0, -0.5, 1], [1, 1, 0.1], "#ff0000");
    const far = (m: MeshBuilder) => m.box([0, -1, -1], [2, 2, 0.1], "#0000ff");
    for (const order of [[near, far], [far, near]]) {
      const frame = renderFrame(build((m) => order.forEach((add) => add(m))), FRONT, SIZE);
      expect(dominant(pixel(frame, 45, 30))).toBe(0);
    }
  });

  it("カメラの後ろにある形は描かず、またぐ形は手前だけを切り取る", () => {
    const behind = renderFrame(build((m) => m.box([0, -1, 8], [2, 2, 1], "#ff0000")), FRONT, SIZE);
    expect(pixel(behind, 45, 30)).toEqual(BACKGROUND);

    const floor = renderFrame(build((m) => m.box([0, -1.1, 0], [40, 0.1, 40], "#00ff00")), FRONT, SIZE);
    expect(dominant(pixel(floor, 45, 55))).toBe(1);
    expect(pixel(floor, 45, 5)).toEqual(BACKGROUND);
  });

  it("貼り付く面の裏側へ回ると、その形を描かない", () => {
    const triangles = build((m) =>
      m.withFacade({ point: [0, 0, 0], normal: [0, 0, 1] }, () =>
        m.box([0, -1, 0], [2, 2, 0.1], "#ff0000"),
      ),
    );
    expect(dominant(pixel(renderFrame(triangles, FRONT, SIZE), 45, 30))).toBe(0);
    const fromBack: Camera = { ...FRONT, pos: [0, 0, -5] };
    expect(pixel(renderFrame(triangles, fromBack, SIZE), 45, 30)).toEqual(BACKGROUND);
  });

  it("面の境目に輪郭線を引く", () => {
    const frame = renderFrame(build((m) => m.box([0, -0.5, 0], [1, 1, 0.1], "#ff0000")), FRONT, SIZE);
    const row = Array.from({ length: SIZE.width }, (_, x) => pixel(frame, x, 30));
    expect(row.filter((rgb) => rgb.every((value) => value === 45))).toHaveLength(2);
  });

  it("supersample を指定しても、出力の大きさは変わらない", () => {
    const frame = renderFrame([], FRONT, { ...SIZE, supersample: 2 });
    expect([frame.width, frame.height]).toEqual([SIZE.width, SIZE.height]);
    expect(pixel(frame, 0, 0)).toEqual(BACKGROUND);
  });
});

describe("cameraBasis", () => {
  it("真上から見下ろすときは、奥が画面の上に来る", () => {
    const { right, up } = cameraBasis({ pos: [0, 5, 0], look: [0, 0, 0], fov: 40 });
    expect(right[0]).toBeCloseTo(1);
    expect(up[2]).toBeCloseTo(-1);
  });
});
