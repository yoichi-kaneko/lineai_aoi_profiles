import { describe, expect, it } from "vitest";
import { elbowOf } from "../../src/blockout/characters";
import { type Vec3, length, sub } from "../../src/blockout/vec";

const SHOULDER: Vec3 = [0, 1.3, 0];
const OUTWARD: Vec3 = [1, 0, 0];
const ARM_LENGTH = 0.27;

describe("elbowOf", () => {
  it.each<[string, Vec3]>([
    ["下げた手", [0, 0.88, 0.22]],
    ["前へ伸ばした手", [0, 1.3, 0.4]],
    ["横へ上げた手", [0.3, 1.5, 0]],
    ["肩と同じ位置の手", SHOULDER],
    ["肘を曲げたい向きにある手", [0.12, 1, 0]],
  ])("%s: 上腕と前腕が同じ長さになる", (_, hand) => {
    const elbow = elbowOf(SHOULDER, hand, OUTWARD, ARM_LENGTH);
    expect(length(sub(elbow, SHOULDER))).toBeCloseTo(ARM_LENGTH);
    expect(length(sub(elbow, hand))).toBeCloseTo(ARM_LENGTH);
  });

  it("前へ伸ばした手では、肘が下と外側へ出る", () => {
    const [x, y] = elbowOf(SHOULDER, [0, 1.3, 0.4], OUTWARD, ARM_LENGTH);
    expect(x).toBeGreaterThan(0);
    expect(y).toBeLessThan(SHOULDER[1]);
  });

  it("腕の長さより遠い手では、肘を中点に置いて伸ばしきる", () => {
    expect(elbowOf(SHOULDER, [0, 1.3, 1], OUTWARD, ARM_LENGTH)).toEqual([0, 1.3, 0.5]);
  });
});
