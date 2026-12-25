import { describe, expect, it } from "vitest";
import type { Triangle } from "../../src/blockout/mesh";
import { buildItems } from "../../src/blockout/scene";
import { type Item, parseRoom } from "../../src/blockout/schema";

const COLOR = "#8b6a4a";

/** JSON と同じ書き方の部品1つを、読み取りから通して三角形にする */
function build(item: Record<string, unknown>): Triangle[] {
  const [parsed]: Item[] = parseRoom({
    label: "試験の部屋",
    shell: {
      size: [4, 2.5, 4],
      walls: [],
      wallColor: "#ffffff",
      floorColors: ["#cccccc", "#bbbbbb"],
      ceilingColor: null,
    },
    items: [item],
    cameras: { front: { label: "正面", pos: [0, 1, 2], look: [0, 1, 0], fov: 45 } },
  }).items;
  return buildItems([parsed], {});
}

const range = (triangles: Triangle[], axis: number): [number, number] => {
  const values = triangles.flatMap(({ points }) => points.map((point) => point[axis]));
  return [Math.min(...values), Math.max(...values)];
};

function expectBounds(triangles: Triangle[], bounds: [number, number][]): void {
  bounds.forEach(([min, max], axis) => {
    const [actualMin, actualMax] = range(triangles, axis);
    expect(actualMin, `軸 ${axis} の最小`).toBeCloseTo(min);
    expect(actualMax, `軸 ${axis} の最大`).toBeCloseTo(max);
  });
}

describe("table", () => {
  const table = { type: "table", at: [1, 0.35, -2], size: [1.2, 0.33, 0.8], color: COLOR };

  it("置いた高さから size のとおりの大きさになり、yaw で向きが変わる", () => {
    expectBounds(build(table), [[0.4, 1.6], [0.35, 0.68], [-2.4, -1.6]]);
    expectBounds(build({ ...table, yaw: 90 }), [[0.6, 1.4], [0.35, 0.68], [-2.6, -1.4]]);
  });
});

/** 天板を除いた、床に届く部分 */
const standingOnFloor = (triangles: Triangle[]): Triangle[] =>
  triangles.filter(({ points }) => points.some((point) => point[1] < 0.01));

describe("counter", () => {
  const counter = { type: "counter", at: [0, 0, -2], size: [2, 1.05, 0.6], color: COLOR };

  it("size のとおりの大きさで、yaw の向きに天板だけが張り出す", () => {
    const front = build(counter);
    expectBounds(front, [[-1, 1], [0, 1.05], [-2.3, -1.7]]);
    // 本体は店員側の端にそろい、客席側（手前）には膝の入る空きが残る
    const [back, customerSide] = range(standingOnFloor(front), 2);
    expect(back).toBeCloseTo(-2.3);
    expect(customerSide).toBeLessThan(-1.9);

    const right = build({ ...counter, yaw: 90 });
    expectBounds(right, [[-0.3, 0.3], [0, 1.05], [-3, -1]]);
    expect(range(standingOnFloor(right), 0)[0]).toBeCloseTo(-0.3);
    expect(range(standingOnFloor(right), 0)[1]).toBeLessThan(0.1);
  });
});

describe("stool", () => {
  it("座面の上面が seat の高さになる", () => {
    const stool = { type: "stool", at: [0, 0, -1], seat: 0.75, color: COLOR };
    expect(range(build(stool), 1)).toEqual([0, 0.75]);
    expect(() => build({ ...stool, yaw: 90 })).toThrow(/items\[0\]\.yaw: 使えない項目/);
  });
});
