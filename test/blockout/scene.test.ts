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
    expect(Object.keys(rooms)).toEqual(
      expect.arrayContaining(["aoi_room", "bar", "gym", "izakaya_zashiki"]),
    );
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

  it("正座の膝は低い座卓の天板の下に収まり、膝を立てて座ると収まらない", () => {
    const furniture = (name: string): Triangle[] =>
      buildItems(rooms.izakaya_zashiki.items.filter((item) => item.name === name), characters);
    const table = furniture("手前の座卓");
    // 天板の上面に接する面だけを残すと、いちばん低い点が天板の下面になる
    const tabletop = table.filter(({ points }) => points.some((point) => point[1] === top(table)));
    // 座布団に座るため、膝の入る高さは座布団の厚みぶん狭くなる
    const kneeRoom = bottom(tabletop) - top(furniture("奥側の座布団"));
    expect(kneeRoom).toBeCloseTo(0.25);

    const knees = (pose: string) =>
      place("aoi", pose, { hands: [[-0.2, 0.6, 0], [0.2, 0.6, 0]] }).filter(({ points }) =>
        points.every((point) => point[2] > 0.25),
      );
    expect(top(knees("sit_seiza"))).toBeLessThan(kneeRoom);
    expect(top(knees("sit_floor"))).toBeGreaterThan(kneeRoom);
  });

  it("yaw が 0 のとき手前を向き、右手は画面の左側に来る", () => {
    const nose = place("aoi", "stand").filter(({ color }) => color.join() === "34,34,34");
    expect(Math.min(...values(nose, 2))).toBeGreaterThan(0);

    const rightHand = place("aoi", "stand", { hands: [[-0.4, 1.2, 0.2], null] });
    const leftHand = place("aoi", "stand", { hands: [null, [0.4, 1.2, 0.2]] });
    expect(Math.min(...values(rightHand, 0))).toBeCloseTo(-Math.max(...values(leftHand, 0)));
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

  it("直接書いた部屋を、同じ中身の用意した部屋と同じに描く", () => {
    const camera = { pos: [0, 1.5, -1], look: [0, 1, -3], fov: 45 };
    const items = [{ type: "character", character: "aoi", pose: "stand", at: [0, 0, -3] }];
    const { cameras, ...inlineRoom } = rooms.aoi_room;
    const inline = buildScene(parseScene({ room: inlineRoom, camera, items }), library);
    expect(inline).toEqual(buildScene(parseScene({ room: "aoi_room", camera, items }), library));

    const named = parseScene({ room: rooms.aoi_room, camera: "top" });
    expect(buildScene(named, library).camera).toEqual(cameras.top);
    expect(() => buildScene(parseScene({ room: inlineRoom, camera: "top" }), library)).toThrow(
      `${inlineRoom.label} にカメラがありません: top（使える名前: なし）`,
    );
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
