import { describe, expect, it } from "vitest";
import {
  idFromFileName,
  parseCamera,
  parseCharacter,
  parseRoom,
  parseScene,
} from "../../src/blockout/schema";

const camera = { pos: [0, 1, 2], look: [0, 1, 0], fov: 45 };

const room = () => ({
  label: "試験の部屋",
  shell: {
    size: [4, 2.5, 4],
    walls: ["back"],
    wallColor: "#ffffff",
    floorColors: ["#cccccc", "#bbbbbb"],
    ceilingColor: null as string | null,
  },
  items: [] as unknown[],
  cameras: { front: { label: "正面", ...camera } } as Record<string, unknown>,
});

const humanoid = () => ({
  label: "人",
  legend: "灰色の人形が人です。",
  kind: "humanoid",
  height: 1.6,
  body: { headRadius: 0.12, torsoRadius: 0.12, shoulderWidth: 0.3 },
  hair: { type: "none" } as Record<string, unknown>,
  colors: { body: "#888888", hand: "#888888", shoe: "#888888", nose: "#222222" },
  poses: { stand: { label: "立つ", type: "stand" } } as Record<string, unknown>,
});

const withItem = (item: unknown) => () => parseRoom({ ...room(), items: [item] }, "r.json");

describe("parseRoom", () => {
  it("省略した yaw を 0 で補い、name を残す", () => {
    const parsed = parseRoom({
      ...room(),
      items: [{ type: "box", name: "台", at: [0, 0, -1], size: [1, 1, 1], color: "#123456" }],
    });
    expect(parsed.items).toEqual([
      { type: "box", name: "台", at: [0, 0, -1], size: [1, 1, 1], color: "#123456", yaw: 0 },
    ]);
  });

  it("誤りのある場所を、ファイル名からの道筋で示す", () => {
    const box = { type: "box", at: [0, 0, 0], size: [1, 1, 1], color: "#123456" };
    expect(withItem({ ...box, type: "sofa" })).toThrow(/^r\.json\.items\[0\]\.type: .*"sofa"/);
    expect(withItem({ ...box, colour: "#fff" })).toThrow("r.json.items[0].colour: 使えない項目です");
    expect(withItem({ ...box, radius: 1 })).toThrow("r.json.items[0].radius: 使えない項目です");
    expect(withItem({ ...box, size: [1, 0, 1] })).toThrow(/items\[0\]\.size\[1\]: 0 より大きい値/);
    expect(withItem({ ...box, at: [0, 0] })).toThrow(/items\[0\]\.at: 3つの値の配列/);
    expect(withItem({ ...box, at: [0, "0", 0] })).toThrow(/items\[0\]\.at\[1\]: 数値/);
    expect(withItem({ ...box, at: [0, 1000, 0] })).toThrow(/items\[0\]\.at\[1\]: -100〜100/);
    expect(withItem({ ...box, color: "red" })).toThrow(/items\[0\]\.color: 色は #rrggbb/);
    expect(withItem(null)).toThrow(/items\[0\]: オブジェクト/);
  });

  it("分割数は 1〜50 の整数だけを受け付ける", () => {
    const shelf = { type: "shelf", at: [0, 0, 0], size: [1, 1, 1], color: "#123456" };
    expect(withItem({ ...shelf, rows: 3 })).not.toThrow();
    expect(withItem({ ...shelf, rows: 2.5 })).toThrow(/rows: 整数/);
    expect(withItem({ ...shelf, rows: 1e6 })).toThrow(/rows: 1〜50/);
  });

  it("壁の名前の誤りと、カメラが1つも無い部屋を拒否する", () => {
    const base = room();
    expect(() => parseRoom({ ...base, shell: { ...base.shell, walls: ["north"] } })).toThrow(/walls\[0\]/);
    expect(() => parseRoom({ ...base, cameras: {} })).toThrow(/cameras: 1つ以上/);
    expect(() => parseRoom({ ...base, cameras: { "Front 1": base.cameras.front } })).toThrow(/英小文字/);
  });
});

describe("parseCamera", () => {
  it("位置と注視点が同じ指定と、範囲外の画角を拒否する", () => {
    expect(parseCamera(camera)).toEqual(camera);
    expect(() => parseCamera({ ...camera, look: camera.pos })).toThrow(/同じ位置/);
    expect(() => parseCamera({ ...camera, fov: 180 })).toThrow(/camera\.fov/);
    expect(() => parseCamera({ ...camera, label: "正面" })).toThrow(/camera\.label: 使えない項目/);
  });
});

describe("parseCharacter", () => {
  it("人の形と鳥の形で、使える項目を分ける", () => {
    expect(parseCharacter(humanoid()).kind).toBe("humanoid");
    expect(() => parseCharacter({ ...humanoid(), kind: "bird" })).toThrow(/使えない項目/);
    expect(() => parseCharacter({ ...humanoid(), poses: { fly: { label: "飛ぶ", type: "fly" } } })).toThrow(
      /poses\.fly\.type/,
    );
  });

  it("座面の高さは椅子のポーズにだけ、髪の色は髪型があるときにだけ求める", () => {
    const withPose = (pose: unknown) => () => parseCharacter({ ...humanoid(), poses: { p: pose } });
    expect(withPose({ label: "座る", type: "chair", seat: 0.45 })).not.toThrow();
    expect(withPose({ label: "座る", type: "chair" })).toThrow(/poses\.p\.seat/);
    expect(withPose({ label: "立つ", type: "stand", seat: 0.45 })).toThrow(/chair のポーズだけ/);
    expect(withPose({ label: "正座する", type: "seiza" })).not.toThrow();
    expect(() => parseCharacter({ ...humanoid(), hair: { type: "ponytail" } })).toThrow(/hair\.color/);
  });
});

describe("parseScene", () => {
  it("カメラを名前でも値でも指定でき、items は省略できる", () => {
    expect(parseScene({ room: "r", camera: "front" })).toEqual({ room: "r", camera: "front", items: [] });
    expect(parseScene({ room: "r", camera }).camera).toEqual(camera);
  });

  it("人形の片手だけを指定できる", () => {
    const item = { type: "character", character: "aoi", pose: "stand", at: [0, 0, 0] };
    const [parsed] = parseScene({ room: "r", camera, items: [{ ...item, hands: [[0, 1, 0], null] }] }).items;
    expect(parsed).toEqual({ ...item, yaw: 0, hands: [[0, 1, 0], null] });
  });

  it("部屋の名前に、ファイルのパスを書けない", () => {
    expect(() => parseScene({ room: "../secrets", camera })).toThrow(/scene\.room/);
  });

  it("部屋のデータを直接書け、その部屋ではカメラを省略できる", () => {
    const { cameras, ...withoutCameras } = room();
    expect(parseScene({ room: room(), camera: "front" }).room).toEqual(parseRoom(room()));
    expect(parseScene({ room: withoutCameras, camera }).room).toEqual({
      ...parseRoom(room()),
      cameras: {},
    });
    expect(() => parseRoom(withoutCameras)).toThrow(/^room\.cameras: /);
    expect(() => parseScene({ room: { ...withoutCameras, cameras: {} }, camera })).toThrow(
      /^scene\.room\.cameras: 1つ以上/,
    );
  });

  it("直接書いた部屋の誤りも、場面のファイル名からの道筋で示す", () => {
    const box = { type: "box", at: [0, 0, 0], size: [1, 0, 1], color: "#123456" };
    expect(() => parseScene({ room: { ...room(), items: [box] }, camera }, "draft.json")).toThrow(
      /^draft\.json\.room\.items\[0\]\.size\[1\]: 0 より大きい値/,
    );
    expect(() => parseScene({ camera })).toThrow(/^scene\.room: 部屋の名前か、部屋のデータ/);
    expect(() => parseScene({ room: 1, camera })).toThrow(/^scene\.room: オブジェクト/);
  });
});

describe("idFromFileName", () => {
  it("区切り文字によらず、拡張子を除いたファイル名を返す", () => {
    expect(idFromFileName("../../assets/blockout/rooms/aoi_room.json")).toBe("aoi_room");
    expect(idFromFileName("rooms\\aoi_room.json")).toBe("aoi_room");
    expect(() => idFromFileName("rooms/My Room.json")).toThrow(/My Room\.json/);
  });
});
