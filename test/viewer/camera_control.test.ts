import { describe, expect, it } from "vitest";
import { parseCamera } from "../../src/blockout/schema";
import { length, sub } from "../../src/blockout/vec";
import { dolly, isUsableCamera, move, orbit, toCameraJson } from "../../viewer/src/camera_control";
import type { Camera } from "../../src/blockout/renderer";

/** 注視点の 2m 手前から、水平に奥を見る */
const camera: Camera = { pos: [1, 1, 0], look: [1, 1, -2], fov: 45 };

const expectPoint = (actual: readonly number[], expected: number[]): void =>
  expected.forEach((value, axis) => expect(actual[axis]).toBeCloseTo(value));

const distance = ({ pos, look }: Camera): number => length(sub(pos, look));

describe("orbit", () => {
  it("注視点と距離を保って回る", () => {
    const turned = orbit(camera, 90, 0);
    expectPoint(turned.pos, [3, 1, -2]);
    expect(turned.look).toEqual(camera.look);
    expect(distance(orbit(camera, 25, 40))).toBeCloseTo(2);
  });

  it("真上と真下の手前で止まり、画面の上下が入れ替わらない", () => {
    const above = orbit(camera, 0, 500);
    expect(above.pos[1]).toBeGreaterThan(2.99);
    expect(above.pos[2]).toBeGreaterThan(camera.look[2]);
    expect(orbit(camera, 0, -500).pos[1]).toBeLessThan(-0.99);
  });

  it("真上から見ている状態からも回せる", () => {
    const top: Camera = { pos: [0, 16, -2.5], look: [0, 0, -2.5], fov: 23 };
    const turned = orbit(top, 0, -30);
    expect(turned.pos.every(Number.isFinite)).toBe(true);
    expect(distance(turned)).toBeCloseTo(16);
  });
});

describe("dolly", () => {
  it("距離を倍率で変え、近すぎ・遠すぎで止まる", () => {
    expectPoint(dolly(camera, 0.5).pos, [1, 1, -1]);
    expect(distance(dolly(camera, 0.0001))).toBeCloseTo(0.3);
    expect(distance(dolly(camera, 10000))).toBeCloseTo(40);
  });
});

describe("move", () => {
  it("カメラと注視点を同じだけ動かす", () => {
    const moved = move(camera, 0.5, 0.2, 1);
    expectPoint(moved.pos, [1.5, 1.2, -1]);
    expectPoint(moved.look, [1.5, 1.2, -3]);
  });

  it("右と奥は、カメラの向きに合わせて決まる", () => {
    // 右（+x）を向くと、奥は +x、右は +z になる
    const facingRight: Camera = { pos: [0, 1, 0], look: [2, 1, 0], fov: 45 };
    expectPoint(move(facingRight, 0, 0, 1).pos, [1, 1, 0]);
    expectPoint(move(facingRight, 1, 0, 0).pos, [0, 1, 1]);
  });

  it("見下ろしていても、奥への移動で高さが変わらない", () => {
    expect(move({ ...camera, pos: [1, 3, 0] }, 0, 0, 1).pos[1]).toBeCloseTo(3);
  });
});

describe("toCameraJson", () => {
  it("場面の camera として読める JSON を、1mm 単位で返す", () => {
    const json = toCameraJson({ pos: [1.23456, -0.00001, 3], look: [0, 1, -2], fov: 46 });
    expect(parseCamera(JSON.parse(json))).toEqual({ pos: [1.235, 0, 3], look: [0, 1, -2], fov: 46 });
    expect(json).not.toContain("-0,");
  });

  it("視点と注視点がごく近いときは、丸めずに向きを残す", () => {
    const near: Camera = { pos: [0.0004, 0.0004, 0.0004], look: [-0.0004, -0.0004, -0.0004], fov: 45 };
    expect(parseCamera(JSON.parse(toCameraJson(near)))).toEqual(near);
  });
});
