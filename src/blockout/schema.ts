import type { Camera } from "./renderer";
import type { Vec3 } from "./vec";

/** 部屋の壁。手前側（front）は z = 0 の面 */
export const WALLS = ["back", "left", "right", "front"] as const;
export type Wall = (typeof WALLS)[number];

/** 床・壁・天井。床の中央の手前端が原点で、奥へ向かって z が減る */
export interface Shell {
  /** [幅, 高さ, 奥行き] */
  size: Vec3;
  walls: Wall[];
  wallColor: string;
  /** 1m 格子の床を塗り分ける2色 */
  floorColors: [string, string];
  /** null なら天井を描かない */
  ceilingColor: string | null;
}

interface ItemBase {
  /** 何を表す部品か。描画には使わず、データを読む人のために書く */
  name?: string;
  at: Vec3;
}

export interface BoxItem extends ItemBase {
  type: "box";
  size: Vec3;
  color: string;
  yaw: number;
}
export interface CylinderItem extends ItemBase {
  type: "cylinder";
  radius: number;
  height: number;
  color: string;
}
export interface BallItem extends ItemBase {
  type: "ball";
  radius: number;
  color: string;
}
/** 壁に貼る窓。`at` は下端の中央、`yaw` は室内を向く向き */
export interface WindowItem extends ItemBase {
  type: "window";
  /** [幅, 高さ] */
  size: [number, number];
  panes: number;
  color: string;
  yaw: number;
}
/** 棚。`at` は底面の中央、`yaw` は棚の正面の向き */
export interface ShelfItem extends ItemBase {
  type: "shelf";
  size: Vec3;
  rows: number;
  color: string;
  yaw: number;
}
export interface RoundTableItem extends ItemBase {
  type: "round_table";
  radius: number;
  height: number;
  color: string;
}
/** 四角いテーブル。`at` は床の上の中央。低くすれば座卓になる */
export interface TableItem extends ItemBase {
  type: "table";
  /** [幅, 天板の上面までの高さ, 奥行き] */
  size: Vec3;
  color: string;
  yaw: number;
}
/** カウンター。`at` は床の上の中央、`yaw` は客席側の向き。客席側は、膝が入るよう天板だけが張り出す */
export interface CounterItem extends ItemBase {
  type: "counter";
  /** [客席に沿った長さ, 天板の上面までの高さ, 天板の奥行き] */
  size: Vec3;
  color: string;
  yaw: number;
}
/** 椅子。`yaw` は座った人が向く向き */
export interface ChairItem extends ItemBase {
  type: "chair";
  seat: number;
  color: string;
  yaw: number;
}
/** 背もたれの無い、一本脚の丸い椅子 */
export interface StoolItem extends ItemBase {
  type: "stool";
  seat: number;
  color: string;
}
/** 人形。`at` は立つ位置・座る位置を床へ下ろした点（椅子なら椅子と同じ値、鳥なら足元） */
export interface CharacterItem extends ItemBase {
  type: "character";
  character: string;
  pose: string;
  yaw: number;
  /** [右手, 左手] の位置。null の手は、ポーズの既定の位置に置く */
  hands?: [Vec3 | null, Vec3 | null];
  /** 座面の高さ。省略時はポーズの値 */
  seat?: number;
  /** 椅子に座ったときに足を置く高さ */
  foot?: number;
}

export type Item =
  | BoxItem
  | CylinderItem
  | BallItem
  | WindowItem
  | ShelfItem
  | RoundTableItem
  | TableItem
  | CounterItem
  | ChairItem
  | StoolItem
  | CharacterItem;

export interface NamedCamera extends Camera {
  label: string;
}

export interface Room {
  label: string;
  shell: Shell;
  items: Item[];
  cameras: Record<string, NamedCamera>;
}

export type HumanoidPose =
  | { type: "stand"; label: string }
  | { type: "chair"; label: string; seat: number }
  /** 床に腰を下ろし、膝を立てて座る */
  | { type: "floor"; label: string }
  /** 正座。膝が低いため、低い座卓にも向かえる */
  | { type: "seiza"; label: string };
export type BirdPose = { type: "perch"; label: string } | { type: "fly"; label: string };

interface CharacterBase {
  label: string;
  /** 下描きの中でこの人形が何を表すかの説明。画像生成のプロンプトへそのまま書ける文にする */
  legend: string;
  /** 頭のてっぺんまでの高さ */
  height: number;
}
export interface Humanoid extends CharacterBase {
  kind: "humanoid";
  body: { headRadius: number; torsoRadius: number; shoulderWidth: number };
  hair: { type: "none" } | { type: "ponytail"; color: string };
  colors: { body: string; hand: string; shoe: string; nose: string };
  poses: Record<string, HumanoidPose>;
}
export interface Bird extends CharacterBase {
  kind: "bird";
  colors: { body: string; wing: string; tail: string; beak: string };
  poses: Record<string, BirdPose>;
}
export type Character = Humanoid | Bird;

/** 描画する場面。部屋に、カメラと、その場面だけの部品を足す */
export interface Scene {
  /** 用意した部屋の名前、またはその場面のために作った部屋 */
  room: string | Room;
  /** 部屋に登録したカメラの名前、または直接の指定 */
  camera: string | Camera;
  items: Item[];
}

/** 部屋と人形のデータ。キーは拡張子を除いたファイル名 */
export interface Library {
  rooms: Record<string, Room>;
  characters: Record<string, Character>;
}

/** 名前でデータを引き当てる。`constructor` など、どのオブジェクトも持つ名前には反応しない */
export function findById<T>(entries: Record<string, T>, id: string): T | undefined {
  return Object.hasOwn(entries, id) ? entries[id] : undefined;
}

const ID_PATTERN = /^[a-z][a-z0-9_]*$/;
const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
/** 寸法の上限（m）。桁の打ち間違いで描画が終わらなくなるのを防ぐ */
const MAX_LENGTH = 100;
/**
 * テーブル・カウンター・椅子の寸法の下限（m）。天板・座面・脚の太さは決まっているため、
 * これより小さいと、床の下や天板の外へはみ出す
 */
const MIN_FURNITURE_LENGTH = 0.1;
const MAX_DIVISIONS = 50;

type Fields = Record<string, unknown>;

function fail(path: string, message: string): never {
  throw new Error(`${path}: ${message}`);
}

/** オブジェクトであることと、知らない項目が無いことを確かめる */
function readObject(value: unknown, path: string, keys: readonly string[]): Fields {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    fail(path, "オブジェクトで指定してください");
  }
  const unknownKey = Object.keys(value).find((key) => !keys.includes(key));
  if (unknownKey !== undefined) fail(`${path}.${unknownKey}`, "使えない項目です");
  return value as Fields;
}

function readMap<T>(
  value: unknown,
  path: string,
  read: (entry: unknown, path: string) => T,
): Record<string, T> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    fail(path, "オブジェクトで指定してください");
  }
  const entries = Object.entries(value).map(([key, entry]): [string, T] => {
    readId(key, `${path}.${key}`);
    return [key, read(entry, `${path}.${key}`)];
  });
  if (entries.length === 0) fail(path, "1つ以上指定してください");
  return Object.fromEntries(entries);
}

function readList<T>(
  value: unknown,
  path: string,
  read: (entry: unknown, path: string) => T,
): T[] {
  if (!Array.isArray(value)) fail(path, "配列で指定してください");
  return value.map((entry, index) => read(entry, `${path}[${index}]`));
}

function readText(value: unknown, path: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    fail(path, "空でない文字列で指定してください");
  }
  return value;
}

function readId(value: unknown, path: string): string {
  if (typeof value !== "string" || !ID_PATTERN.test(value)) {
    fail(path, "名前は英小文字で始め、英小文字・数字・アンダースコアで指定してください");
  }
  return value;
}

function readColor(value: unknown, path: string): string {
  if (typeof value !== "string" || !COLOR_PATTERN.test(value)) {
    fail(path, "色は #rrggbb で指定してください");
  }
  return value;
}

function readNumber(value: unknown, path: string, min = -MAX_LENGTH, max = MAX_LENGTH): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    fail(path, "数値で指定してください");
  }
  if (value < min || value > max) fail(path, `${min}〜${max} で指定してください（${value}）`);
  return value;
}

function readLength(value: unknown, path: string): number {
  const number = readNumber(value, path);
  if (number <= 0) fail(path, `0 より大きい値で指定してください（${number}）`);
  return number;
}

function readFurnitureLength(value: unknown, path: string): number {
  return readNumber(value, path, MIN_FURNITURE_LENGTH);
}

function readCount(value: unknown, path: string): number {
  const number = readNumber(value, path, 1, MAX_DIVISIONS);
  if (!Number.isInteger(number)) fail(path, `整数で指定してください（${number}）`);
  return number;
}

function readYaw(value: unknown, path: string): number {
  return value === undefined ? 0 : readNumber(value, path, -360, 360);
}

function readTuple(value: unknown, path: string, count: number): unknown[] {
  if (!Array.isArray(value) || value.length !== count) {
    fail(path, `${count}つの値の配列で指定してください`);
  }
  return value;
}

function readPoint(value: unknown, path: string): Vec3 {
  const [x, y, z] = readTuple(value, path, 3);
  return [readNumber(x, `${path}[0]`), readNumber(y, `${path}[1]`), readNumber(z, `${path}[2]`)];
}

function readSize(value: unknown, path: string, read = readLength): Vec3 {
  const [x, y, z] = readTuple(value, path, 3);
  return [read(x, `${path}[0]`), read(y, `${path}[1]`), read(z, `${path}[2]`)];
}

function readChoice<T extends string>(value: unknown, path: string, choices: readonly T[]): T {
  const choice = choices.find((candidate) => candidate === value);
  if (choice === undefined) {
    fail(path, `${choices.join(" / ")} のいずれかで指定してください（${JSON.stringify(value)}）`);
  }
  return choice;
}

const CAMERA_KEYS = ["pos", "look", "fov"] as const;

function readCameraFields(fields: Fields, path: string): Camera {
  const pos = readPoint(fields.pos, `${path}.pos`);
  const look = readPoint(fields.look, `${path}.look`);
  if (Math.hypot(pos[0] - look[0], pos[1] - look[1], pos[2] - look[2]) < 1e-3) {
    fail(path, "pos と look が同じ位置です");
  }
  return { pos, look, fov: readNumber(fields.fov, `${path}.fov`, 5, 120) };
}

export function parseCamera(value: unknown, path = "camera"): Camera {
  return readCameraFields(readObject(value, path, CAMERA_KEYS), path);
}

function parseNamedCamera(value: unknown, path: string): NamedCamera {
  const fields = readObject(value, path, ["label", ...CAMERA_KEYS]);
  return { label: readText(fields.label, `${path}.label`), ...readCameraFields(fields, path) };
}

function parseShell(value: unknown, path: string): Shell {
  const fields = readObject(value, path, [
    "size",
    "walls",
    "wallColor",
    "floorColors",
    "ceilingColor",
  ]);
  const [floorA, floorB] = readTuple(fields.floorColors, `${path}.floorColors`, 2);
  return {
    size: readSize(fields.size, `${path}.size`),
    walls: readList(fields.walls, `${path}.walls`, (wall, at) => readChoice(wall, at, WALLS)),
    wallColor: readColor(fields.wallColor, `${path}.wallColor`),
    floorColors: [
      readColor(floorA, `${path}.floorColors[0]`),
      readColor(floorB, `${path}.floorColors[1]`),
    ],
    ceilingColor:
      fields.ceilingColor === null ? null : readColor(fields.ceilingColor, `${path}.ceilingColor`),
  };
}

/** 部品の種類ごとに、`type` / `name` / `at` 以外の項目とその読み方を定める */
const ITEM_READERS: {
  [T in Item["type"]]: {
    keys: readonly string[];
    read: (fields: Fields, path: string) => Omit<Extract<Item, { type: T }>, keyof ItemBase | "type">;
  };
} = {
  box: {
    keys: ["size", "color", "yaw"],
    read: (f, path) => ({
      size: readSize(f.size, `${path}.size`),
      color: readColor(f.color, `${path}.color`),
      yaw: readYaw(f.yaw, `${path}.yaw`),
    }),
  },
  cylinder: {
    keys: ["radius", "height", "color"],
    read: (f, path) => ({
      radius: readLength(f.radius, `${path}.radius`),
      height: readLength(f.height, `${path}.height`),
      color: readColor(f.color, `${path}.color`),
    }),
  },
  ball: {
    keys: ["radius", "color"],
    read: (f, path) => ({
      radius: readLength(f.radius, `${path}.radius`),
      color: readColor(f.color, `${path}.color`),
    }),
  },
  window: {
    keys: ["size", "panes", "color", "yaw"],
    read: (f, path) => {
      const [width, height] = readTuple(f.size, `${path}.size`, 2);
      return {
        size: [readLength(width, `${path}.size[0]`), readLength(height, `${path}.size[1]`)],
        panes: readCount(f.panes, `${path}.panes`),
        color: readColor(f.color, `${path}.color`),
        yaw: readYaw(f.yaw, `${path}.yaw`),
      };
    },
  },
  shelf: {
    keys: ["size", "rows", "color", "yaw"],
    read: (f, path) => ({
      size: readSize(f.size, `${path}.size`),
      rows: readCount(f.rows, `${path}.rows`),
      color: readColor(f.color, `${path}.color`),
      yaw: readYaw(f.yaw, `${path}.yaw`),
    }),
  },
  round_table: {
    keys: ["radius", "height", "color"],
    read: (f, path) => ({
      radius: readLength(f.radius, `${path}.radius`),
      height: readFurnitureLength(f.height, `${path}.height`),
      color: readColor(f.color, `${path}.color`),
    }),
  },
  table: {
    keys: ["size", "color", "yaw"],
    read: (f, path) => ({
      size: readSize(f.size, `${path}.size`, readFurnitureLength),
      color: readColor(f.color, `${path}.color`),
      yaw: readYaw(f.yaw, `${path}.yaw`),
    }),
  },
  counter: {
    keys: ["size", "color", "yaw"],
    read: (f, path) => ({
      size: readSize(f.size, `${path}.size`, readFurnitureLength),
      color: readColor(f.color, `${path}.color`),
      yaw: readYaw(f.yaw, `${path}.yaw`),
    }),
  },
  chair: {
    keys: ["seat", "color", "yaw"],
    read: (f, path) => ({
      seat: readFurnitureLength(f.seat, `${path}.seat`),
      color: readColor(f.color, `${path}.color`),
      yaw: readYaw(f.yaw, `${path}.yaw`),
    }),
  },
  stool: {
    keys: ["seat", "color"],
    read: (f, path) => ({
      seat: readFurnitureLength(f.seat, `${path}.seat`),
      color: readColor(f.color, `${path}.color`),
    }),
  },
  character: {
    keys: ["character", "pose", "yaw", "hands", "seat", "foot"],
    read: (f, path) => {
      const readHand = (hand: unknown, at: string) => (hand === null ? null : readPoint(hand, at));
      const hands = f.hands === undefined ? undefined : readTuple(f.hands, `${path}.hands`, 2);
      return {
        character: readId(f.character, `${path}.character`),
        pose: readId(f.pose, `${path}.pose`),
        yaw: readYaw(f.yaw, `${path}.yaw`),
        ...(hands && {
          hands: [readHand(hands[0], `${path}.hands[0]`), readHand(hands[1], `${path}.hands[1]`)],
        }),
        ...(f.seat !== undefined && { seat: readLength(f.seat, `${path}.seat`) }),
        ...(f.foot !== undefined && { foot: readNumber(f.foot, `${path}.foot`, 0) }),
      };
    },
  },
};

const ITEM_TYPES = Object.keys(ITEM_READERS) as Item["type"][];
const ALL_ITEM_KEYS = [
  "type",
  "name",
  "at",
  ...new Set(ITEM_TYPES.flatMap((type) => ITEM_READERS[type].keys)),
];

function parseItem(value: unknown, path: string): Item {
  const type = readChoice(readObject(value, path, ALL_ITEM_KEYS).type, `${path}.type`, ITEM_TYPES);
  const { keys, read } = ITEM_READERS[type];
  const fields = readObject(value, path, ["type", "name", "at", ...keys]);
  return {
    type,
    ...(fields.name !== undefined && { name: readText(fields.name, `${path}.name`) }),
    at: readPoint(fields.at, `${path}.at`),
    ...read(fields, path),
  } as Item;
}

function readRoom(value: unknown, path: string, needsCameras: boolean): Room {
  const fields = readObject(value, path, ["label", "shell", "items", "cameras"]);
  return {
    label: readText(fields.label, `${path}.label`),
    shell: parseShell(fields.shell, `${path}.shell`),
    items: readList(fields.items, `${path}.items`, parseItem),
    cameras:
      fields.cameras === undefined && !needsCameras
        ? {}
        : readMap(fields.cameras, `${path}.cameras`, parseNamedCamera),
  };
}

export function parseRoom(value: unknown, path = "room"): Room {
  return readRoom(value, path, true);
}

function parseHumanoidPose(value: unknown, path: string): HumanoidPose {
  const fields = readObject(value, path, ["type", "label", "seat"]);
  const type = readChoice(fields.type, `${path}.type`, ["stand", "chair", "floor", "seiza"]);
  const label = readText(fields.label, `${path}.label`);
  if (type === "chair") return { type, label, seat: readLength(fields.seat, `${path}.seat`) };
  if (fields.seat !== undefined) fail(`${path}.seat`, "chair のポーズだけで使えます");
  return { type, label };
}

function parseBirdPose(value: unknown, path: string): BirdPose {
  const fields = readObject(value, path, ["type", "label"]);
  return {
    type: readChoice(fields.type, `${path}.type`, ["perch", "fly"]),
    label: readText(fields.label, `${path}.label`),
  };
}

function readColors<K extends string>(
  value: unknown,
  path: string,
  keys: readonly K[],
): Record<K, string> {
  const fields = readObject(value, path, keys);
  return Object.fromEntries(
    keys.map((key) => [key, readColor(fields[key], `${path}.${key}`)]),
  ) as Record<K, string>;
}

function parseHair(value: unknown, path: string): Humanoid["hair"] {
  const fields = readObject(value, path, ["type", "color"]);
  const type = readChoice(fields.type, `${path}.type`, ["none", "ponytail"]);
  if (type === "ponytail") return { type, color: readColor(fields.color, `${path}.color`) };
  if (fields.color !== undefined) fail(`${path}.color`, "髪型が none のときは使えません");
  return { type };
}

export function parseCharacter(value: unknown, path = "character"): Character {
  const baseKeys = ["label", "legend", "kind", "height", "colors", "poses"];
  const fields = readObject(value, path, [...baseKeys, "body", "hair"]);
  const kind = readChoice(fields.kind, `${path}.kind`, ["humanoid", "bird"]);
  const base = {
    label: readText(fields.label, `${path}.label`),
    legend: readText(fields.legend, `${path}.legend`),
    height: readLength(fields.height, `${path}.height`),
  };
  if (kind === "bird") {
    readObject(value, path, baseKeys);
    return {
      ...base,
      kind,
      colors: readColors(fields.colors, `${path}.colors`, ["body", "wing", "tail", "beak"]),
      poses: readMap(fields.poses, `${path}.poses`, parseBirdPose),
    };
  }
  const bodyPath = `${path}.body`;
  const body = readObject(fields.body, bodyPath, ["headRadius", "torsoRadius", "shoulderWidth"]);
  return {
    ...base,
    kind,
    body: {
      headRadius: readLength(body.headRadius, `${bodyPath}.headRadius`),
      torsoRadius: readLength(body.torsoRadius, `${bodyPath}.torsoRadius`),
      shoulderWidth: readLength(body.shoulderWidth, `${bodyPath}.shoulderWidth`),
    },
    hair: parseHair(fields.hair, `${path}.hair`),
    colors: readColors(fields.colors, `${path}.colors`, ["body", "hand", "shoe", "nose"]),
    poses: readMap(fields.poses, `${path}.poses`, parseHumanoidPose),
  };
}

/** 場面の部屋を、用意した部屋の名前か、部屋のデータそのものとして読む */
function readSceneRoom(value: unknown, path: string): string | Room {
  if (typeof value === "string") return readId(value, path);
  if (value === undefined) fail(path, "部屋の名前か、部屋のデータを指定してください");
  // カメラは場面の `camera` へ直接書けるため、部屋のデータには無くてもよい
  return readRoom(value, path, false);
}

export function parseScene(value: unknown, path = "scene"): Scene {
  const fields = readObject(value, path, ["room", "camera", "items"]);
  return {
    room: readSceneRoom(fields.room, `${path}.room`),
    camera:
      typeof fields.camera === "string"
        ? readId(fields.camera, `${path}.camera`)
        : parseCamera(fields.camera, `${path}.camera`),
    items: fields.items === undefined ? [] : readList(fields.items, `${path}.items`, parseItem),
  };
}

/** データのファイル名（`aoi_room.json` など）から、部屋や人形を指す名前を取り出す */
export function idFromFileName(filePath: string): string {
  const fileName = filePath.split(/[\\/]/).at(-1) ?? "";
  return readId(fileName.replace(/\.json$/, ""), fileName);
}
