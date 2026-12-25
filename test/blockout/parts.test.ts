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

  it("下限の大きさでも寸法からはみ出さず、それより小さい値は拒否する", () => {
    const smallest = build({ ...table, size: [0.1, 0.1, 0.1] });
    expectBounds(smallest, [[0.95, 1.05], [0.35, 0.45], [-2.05, -1.95]]);
    for (const size of [[0.05, 0.33, 0.8], [1.2, 0.02, 0.8], [1.2, 0.33, 0.05]]) {
      expect(() => build({ ...table, size })).toThrow(/items\[0\]\.size\[\d\]: 0\.1〜100/);
    }
  });
});

describe("round_table", () => {
  const roundTable = { type: "round_table", at: [0, 0, -1], radius: 0.4, height: 0.7, color: COLOR };

  it("下限の高さでも床の下へ張り出さず、それより低い値は拒否する", () => {
    expect(range(build(roundTable), 1)).toEqual([0, 0.7]);
    expect(range(build({ ...roundTable, height: 0.1 }), 1)).toEqual([0, 0.1]);
    expect(() => build({ ...roundTable, height: 0.02 })).toThrow(/items\[0\]\.height: 0\.1〜100/);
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

  it("下限の高さでも床の下へ張り出さず、それより低い値は拒否する", () => {
    expect(range(build({ ...counter, size: [2, 0.1, 0.6] }), 1)).toEqual([0, 0.1]);
    expect(() => build({ ...counter, size: [2, 0.02, 0.6] })).toThrow(/size\[1\]: 0\.1〜100/);
  });
});

describe("chair", () => {
  const chair = { type: "chair", at: [0, 0, -1], seat: 0.45, color: COLOR };

  it("下限の高さでも床の下へ張り出さず、それより低い値は拒否する", () => {
    expect(range(build(chair), 1)[0]).toBe(0);
    expect(range(build({ ...chair, seat: 0.1 }), 1)[0]).toBe(0);
    expect(() => build({ ...chair, seat: 0.02 })).toThrow(/items\[0\]\.seat: 0\.1〜100/);
  });
});

describe("stool", () => {
  const stool = { type: "stool", at: [0, 0, -1], seat: 0.75, color: COLOR };

  it("座面の上面が seat の高さになる", () => {
    expect(range(build(stool), 1)).toEqual([0, 0.75]);
    expect(() => build({ ...stool, yaw: 90 })).toThrow(/items\[0\]\.yaw: 使えない項目/);
  });

  it("下限の高さでも床の下へ張り出さず、それより低い値は拒否する", () => {
    expect(range(build({ ...stool, seat: 0.1 }), 1)).toEqual([0, 0.1]);
    expect(() => build({ ...stool, seat: 0.08 })).toThrow(/items\[0\]\.seat: 0\.1〜100/);
  });
});
