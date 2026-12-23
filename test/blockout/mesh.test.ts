import { describe, expect, it } from "vitest";
import { MeshBuilder, type Triangle, parseColor } from "../../src/blockout/mesh";
import { type Vec3, cross, dot, scale, add, sub } from "../../src/blockout/vec";

const COLOR = "#336699";

function build(run: (mesh: MeshBuilder) => void): Triangle[] {
  const mesh = new MeshBuilder();
  run(mesh);
  return mesh.triangles;
}

const centroid = ({ points: [a, b, c] }: Triangle): Vec3 => scale(add(add(a, b), c), 1 / 3);

/** 凸な立体なら、どの面も法線と頂点の並びが中心から外を向く */
function expectOutward(triangles: Triangle[], center: Vec3): void {
  expect(triangles.length).toBeGreaterThan(0);
  for (const triangle of triangles) {
    const [a, b, c] = triangle.points;
    const outward = sub(centroid(triangle), center);
    expect(dot(triangle.normal, outward)).toBeGreaterThan(0);
    expect(dot(cross(sub(b, a), sub(c, a)), outward)).toBeGreaterThan(0);
  }
}

describe("MeshBuilder", () => {
  it("直方体は、回しても全ての面が外を向く", () => {
    expectOutward(build((m) => m.box([1, 2, 3], [1, 2, 3], COLOR, 30)), [1, 3, 3]);
  });

  it("円柱と円錐台は、側面とふたの両方が外を向く", () => {
    expectOutward(build((m) => m.tube([0, 0, 0], [0, 1, 0], 0.5, 0.5, COLOR)), [0, 0.5, 0]);
    expectOutward(build((m) => m.tube([0, 0, 0], [1, 0.5, 0.2], 0.4, 0.1, COLOR)), [0.4, 0.2, 0.08]);
  });

  it("球は、全ての面が外を向き、極のつぶれた三角形を含まない", () => {
    const triangles = build((m) => m.ball([0, 1, 0], 0.5, COLOR, 18));
    expectOutward(triangles, [0, 1, 0]);
    expect(triangles).toHaveLength(18 * 18 * 2 - 18 * 2);
  });

  it("withFacade の中で足した形だけに、貼り付く面を付ける", () => {
    const facade = { point: [0, 0, 0], normal: [0, 0, 1] } as const;
    const triangles = build((m) => {
      m.withFacade(facade, () => m.box([0, 0, 0], [1, 1, 1], COLOR));
      m.box([2, 0, 0], [1, 1, 1], COLOR);
    });
    expect(triangles.slice(0, 12).every((t) => t.facade === facade)).toBe(true);
    expect(triangles.slice(12).every((t) => t.facade === undefined)).toBe(true);
  });
});

describe("parseColor", () => {
  it("#rrggbb を3つの値にする", () => {
    expect(parseColor("#ff8000")).toEqual([255, 128, 0]);
  });
});
