import { describe, expect, it } from "vitest";
import type { Triangle } from "../../src/blockout/mesh";
import { loadLibrary } from "../../src/blockout/render_blockout";
import { buildItems, buildRoom, buildRooms, buildScene, cameraAngleOf } from "../../src/blockout/scene";
import { type CharacterItem, parseScene } from "../../src/blockout/schema";

/** リポジトリにある実際のデータ。読み込めること自体が、データの検証になる */
const library = loadLibrary();
const { rooms, characters } = library;

const place = (character: string, pose: string, extra: Partial<CharacterItem> = {}): Triangle[] =>
  buildItems([{ type: "character", character, pose, at: [0, 0, 0], yaw: 0, ...extra }], characters);

const values = (triangles: Triangle[], axis: number): number[] =>
  triangles.flatMap(({ points }) => points.map((point) => point[axis]));
const top = (triangles: Triangle[]): number => Math.max(...values(triangles, 1));
const bottom = (triangles: Triangle[]): number => Math.min(...values(triangles, 1));

describe("部屋と人形のデータ", () => {
  it("用意した部屋と人形がそろっている", () => {
    expect(Object.keys(rooms)).toEqual(expect.arrayContaining(["aoi_room", "bar", "gym"]));
    expect(Object.keys(characters)).toEqual(
      expect.arrayContaining(["aoi", "hotaru", "ruri", "staff", "urushi"]),
    );
  });

  it("部屋の家具が、壁・床・天井の内側に収まっている", () => {
    // 窓は壁に、棚は背板の厚みぶんだけ壁に重なる
    const tolerance = 0.05;
    for (const [id, room] of Object.entries(rooms)) {
      const [width, height, depth] = room.shell.size;
      const furniture = buildItems(room.items, characters);
      const range = (axis: number) => [
        Math.min(...values(furniture, axis)),
        Math.max(...values(furniture, axis)),
      ];
      const limits = [[-width / 2, width / 2], [0, height], [-depth, 0]];
      limits.forEach(([min, max], axis) => {
        expect(range(axis)[0], `${id} の軸 ${axis}`).toBeGreaterThanOrEqual(min - tolerance);
        expect(range(axis)[1], `${id} の軸 ${axis}`).toBeLessThanOrEqual(max + tolerance);
      });
    }
  });

  it("全ての人形が、どのポーズでも床に埋まらない", () => {
    for (const [id, { poses }] of Object.entries(characters)) {
      for (const pose of Object.keys(poses)) {
        expect(bottom(place(id, pose)), `${id} の ${pose}`).toBeGreaterThan(-0.005);
      }
    }
  });
});

describe("人形", () => {
  it("立った高さが、データの身長と一致する", () => {
    expect(top(place("aoi", "stand"))).toBeCloseTo(characters.aoi.height, 2);
    expect(top(place("staff", "stand"))).toBeCloseTo(characters.staff.height, 2);
    expect(top(place("ruri", "perch"))).toBeCloseTo(characters.ruri.height, 2);
  });

  it("座面の高さを変えると、その分だけ頭が上がる", () => {
    const low = top(place("aoi", "sit_chair", { seat: 0.45 }));
    expect(top(place("aoi", "sit_chair", { seat: 0.72, foot: 0.25 })) - low).toBeCloseTo(0.27);
    expect(top(place("aoi", "sit_chair"))).toBeCloseTo(low);
  });

  it("yaw が 0 のとき手前を向き、右手は画面の左側に来る", () => {
    const nose = place("aoi", "stand").filter(({ color }) => color.join() === "34,34,34");
    expect(Math.min(...values(nose, 2))).toBeGreaterThan(0);

    const rightHand = place("aoi", "stand", { hands: [[-0.4, 1.2, 0.2], null] });
    const leftHand = place("aoi", "stand", { hands: [null, [0.4, 1.2, 0.2]] });
    expect(Math.min(...values(rightHand, 0))).toBeCloseTo(-Math.max(...values(leftHand, 0)));
  });

  describe("首の向き", () => {
    /** 鼻とくちばしの色 */
    const FACE = "34,34,34";
    /** 碧衣のポニーテールの色 */
    const HAIR = "79,182,201";
    const ofColor = (triangles: Triangle[], ...colors: string[]) =>
      triangles.filter(({ color }) => colors.includes(color.join()));
    const notOfColor = (triangles: Triangle[], ...colors: string[]) =>
      triangles.filter(({ color }) => !colors.includes(color.join()));

    it.each([
      ["aoi", "stand"],
      ["aoi", "sit_chair"],
      ["aoi", "sit_floor"],
      ["ruri", "perch"],
      ["ruri", "fly"],
    ])("%s の %s: 省くと、体と同じ向きを指定したときと同じ形になる", (character, pose) => {
      expect(place(character, pose, { yaw: 25, headYaw: 0 })).toEqual(
        place(character, pose, { yaw: 25 }),
      );
    });

    it("正の値で人形自身の左、負の値で右を向く", () => {
      // yaw が 0 の人形は手前を向くため、人形自身の左は +x になる
      for (const [character, pose] of [["aoi", "stand"], ["ruri", "perch"]]) {
        const left = ofColor(place(character, pose, { headYaw: 90 }), FACE);
        const right = ofColor(place(character, pose, { headYaw: -90 }), FACE);
        expect(left.length, character).toBeGreaterThan(0);
        expect(Math.min(...values(left, 0)), character).toBeGreaterThan(0);
        expect(Math.max(...values(right, 0)), character).toBeLessThan(0);
      }
    });

    it("髪は顔の反対側へ回り、体と手足は動かない", () => {
      const front = place("aoi", "stand");
      const turned = place("aoi", "stand", { headYaw: 90 });
      expect(ofColor(turned, HAIR).length).toBeGreaterThan(0);
      expect(Math.max(...values(ofColor(turned, HAIR), 0))).toBeLessThan(0);
      expect(notOfColor(turned, FACE, HAIR)).toEqual(notOfColor(front, FACE, HAIR));
    });
  });

  it("人形やポーズの名前の誤りと、合わない指定を拒否する", () => {
    expect(() => place("nobody", "stand")).toThrow(/人形のデータがありません: nobody/);
    expect(() => place("aoi", "fly")).toThrow(/aoi の人形: ポーズがありません: fly/);
    expect(() => place("aoi", "stand", { seat: 0.45 })).toThrow(/椅子に座るポーズだけ/);
    expect(() => place("ruri", "perch", { hands: [null, null] })).toThrow(/鳥の人形では/);
  });

  it("どのオブジェクトも持つ名前を、登録済みと取り違えない", () => {
    expect(() => place("constructor", "stand")).toThrow(/人形のデータがありません: constructor/);
    expect(() => place("aoi", "constructor")).toThrow(/ポーズがありません: constructor/);
    expect(() => place("ruri", "constructor")).toThrow(/ポーズがありません: constructor/);
  });
});

describe("cameraAngleOf", () => {
  const facing = (yaw: number) => ({ at: [1, 0, -2] as const, yaw });

  it("正面を0度、真横を90度、真後ろを180度とし、左右を区別しない", () => {
    expect(cameraAngleOf(facing(0), [1, 1.5, 3])).toBe(0);
    expect(cameraAngleOf(facing(0), [4, 1.5, -2])).toBe(90);
    expect(cameraAngleOf(facing(0), [-4, 1.5, -2])).toBe(90);
    expect(cameraAngleOf(facing(0), [1, 1.5, -5])).toBe(180);
    expect(cameraAngleOf(facing(90), [4, 1.5, -2])).toBe(0);
    expect(cameraAngleOf(facing(-90), [4, 1.5, -2])).toBe(180);
  });

  it("カメラの高さと、yaw を360度回した値の違いに左右されない", () => {
    expect(cameraAngleOf(facing(0), [3, 0.2, 0])).toBe(45);
    expect(cameraAngleOf(facing(0), [3, 9, 0])).toBe(45);
    expect(cameraAngleOf(facing(360), [3, 1.5, 0])).toBe(45);
  });

  it("カメラが真上にあるときは null を返す", () => {
    expect(cameraAngleOf(facing(0), [1, 6, -2])).toBeNull();
  });

  // #372 で画像を生成して比べた場面。文章の指定は順に、真横・背面・背面
  it.each([
    { scene: "バー", at: [-0.85, 0, -1.95], yaw: -90, pos: [0.35, 1.5, -0.05], angle: 122 },
    { scene: "自室", at: [-0.2, 0, -2.35], yaw: -118, pos: [1.35, 1.4, -0.75], angle: 162 },
    { scene: "側屈", at: [0.45, 0, -2], yaw: 180, pos: [0.3, 1.3, 1.25], angle: 177 },
  ] as const)("比較に使った$sceneの場面は $angle 度になる", ({ at, yaw, pos, angle }) => {
    expect(cameraAngleOf({ at, yaw }, pos)).toBe(angle);
  });
});

describe("buildScene", () => {
  it("名前のカメラを部屋から引き当て、置いた人形の凡例を重複なく返す", () => {
    const aoi = { type: "character", character: "aoi", pose: "stand", at: [0, 0, -2] };
    const ruri = { type: "character", character: "ruri", pose: "fly", at: [0.5, 1.5, -2] };
    const scene = parseScene({ room: "aoi_room", camera: "top", items: [aoi, ruri, aoi] });
    const built = buildScene(scene, library);
    expect(built.camera).toMatchObject({ fov: rooms.aoi_room.cameras.top.fov });
    expect(built.legends).toEqual([characters.aoi.legend, characters.ruri.legend]);
    expect(built.triangles.length).toBeGreaterThan(buildRoom(rooms.aoi_room, characters).length);
  });

  it("人形ごとのカメラ方向を、置いた順に、同じ人形もまとめずに返す", () => {
    const place = (character: string, pose: string, yaw: number) => ({
      type: "character",
      character,
      pose,
      at: [0, 0, -3],
      yaw,
    });
    const scene = parseScene({
      room: "aoi_room",
      camera: { pos: [0, 1.5, -1], look: [0, 1, -3], fov: 45 },
      items: [place("aoi", "stand", 180), place("ruri", "perch", 90), place("aoi", "stand", 0)],
    });
    expect(buildScene(scene, library).cameraAngles).toEqual([
      { character: "aoi", angle: 180 },
      { character: "ruri", angle: 90 },
      { character: "aoi", angle: 0 },
    ]);
  });

  it("カメラ方向は体の向きで求め、首の向きに左右されない", () => {
    const angleWith = (extra: object) =>
      buildScene(
        parseScene({
          room: "aoi_room",
          camera: { pos: [0, 1.5, -1], look: [0, 1, -3], fov: 45 },
          items: [
            { type: "character", character: "aoi", pose: "stand", at: [0, 0, -3], yaw: 180, ...extra },
          ],
        }),
        library,
      ).cameraAngles;
    expect(angleWith({ headYaw: 120 })).toEqual([{ character: "aoi", angle: 180 }]);
    expect(angleWith({ headYaw: 120 })).toEqual(angleWith({}));
  });

  it("部屋やカメラの名前の誤りは、使える名前を添えて知らせる", () => {
    expect(() => buildScene(parseScene({ room: "nowhere", camera: "top" }), library)).toThrow(
      /部屋のデータがありません: nowhere/,
    );
    expect(() => buildScene(parseScene({ room: "aoi_room", camera: "back" }), library)).toThrow(
      /使える名前: .*top/,
    );
    expect(() => buildScene(parseScene({ room: "constructor", camera: "top" }), library)).toThrow(
      /部屋のデータがありません: constructor/,
    );
    expect(() =>
      buildScene(parseScene({ room: "aoi_room", camera: "constructor" }), library),
    ).toThrow(/カメラがありません: constructor/);
  });
});

describe("buildRooms", () => {
  it("全ての部屋を作り、作れない部屋があれば名前を添えて知らせる", () => {
    expect(Object.keys(buildRooms(library))).toEqual(Object.keys(rooms));
    expect(buildRooms({ rooms: {}, characters })).toEqual({});

    const ghost: CharacterItem = {
      type: "character",
      character: "nobody",
      pose: "stand",
      at: [0, 0, -1],
      yaw: 0,
    };
    const broken = { ...rooms.aoi_room, items: [ghost] };
    expect(() => buildRooms({ rooms: { ...rooms, broken }, characters })).toThrow(
      "broken.json: 人形のデータがありません: nobody",
    );
  });
});
