import { buildBird, buildHumanoid } from "./characters";
import type { MeshBuilder } from "./mesh";
import {
  type ChairItem,
  type Character,
  type CharacterItem,
  type CounterItem,
  type Item,
  type RoundTableItem,
  type ShelfItem,
  type Shell,
  type StoolItem,
  type TableItem,
  type WindowItem,
  findById,
} from "./schema";
import { type Vec3, add, directionOf, scale, sideOf } from "./vec";

const WINDOW_FRAME_COLOR = "#4c5560";
const SHELF_BACK_COLOR = "#5d4c3d";
const TABLE_LEG_COLOR = "#5b4028";
const STOOL_LEG_COLOR = "#b9bec6";
/** カウンターの本体の奥行きが、天板の奥行きに占める割合。残りが客席側の膝の入る空き */
const COUNTER_BODY_RATIO = 0.55;

const up = (y: number): Vec3 => [0, y, 0];

/** 床・壁・天井。どの面も、部屋の外側からは見えない */
export function buildShell(mesh: MeshBuilder, shell: Shell): void {
  const [width, height, depth] = shell.size;
  const x = width / 2;

  const face = (a: Vec3, b: Vec3, c: Vec3, d: Vec3, normal: Vec3, color: string): void =>
    mesh.withFacade({ point: a, normal }, () => mesh.quad(a, b, c, d, color));

  // 遠近の手がかりになるよう、床を 1m の格子に塗り分ける
  for (let i = 0; i < Math.ceil(width); i++) {
    for (let k = 0; k < Math.ceil(depth); k++) {
      const x0 = -x + i;
      const x1 = Math.min(x0 + 1, x);
      const z0 = -k;
      const z1 = Math.max(z0 - 1, -depth);
      const color = shell.floorColors[(i + k) % 2];
      face([x0, 0, z0], [x1, 0, z0], [x1, 0, z1], [x0, 0, z1], [0, 1, 0], color);
    }
  }

  const corner = (side: number, y: number, z: number): Vec3 => [side * x, y, z];
  const wall = (from: [number, number], to: [number, number], normal: Vec3): void =>
    face(
      corner(from[0], 0, from[1]),
      corner(to[0], 0, to[1]),
      corner(to[0], height, to[1]),
      corner(from[0], height, from[1]),
      normal,
      shell.wallColor,
    );
  if (shell.walls.includes("back")) wall([-1, -depth], [1, -depth], [0, 0, 1]);
  if (shell.walls.includes("left")) wall([-1, 0], [-1, -depth], [1, 0, 0]);
  if (shell.walls.includes("right")) wall([1, -depth], [1, 0], [-1, 0, 0]);
  if (shell.walls.includes("front")) wall([1, 0], [-1, 0], [0, 0, -1]);
  if (shell.ceilingColor) {
    face(
      corner(-1, height, -depth),
      corner(1, height, -depth),
      corner(1, height, 0),
      corner(-1, height, 0),
      [0, -1, 0],
      shell.ceilingColor,
    );
  }
}

/** 窓は壁に貼り付くため、壁と同じく裏側からは見えないものとして扱う */
function buildWindow(mesh: MeshBuilder, { at, size: [width, height], panes, color, yaw }: WindowItem): void {
  const forward = directionOf(yaw);
  const side = sideOf(yaw);
  mesh.withFacade({ point: at, normal: forward }, () => {
    mesh.box(add(at, scale(forward, 0.01)), [width, height, 0.02], color, yaw);
    const frame = add(at, scale(forward, 0.03));
    for (let i = 0; i <= panes; i++) {
      const offset = -width / 2 + (width * i) / panes;
      mesh.box(add(frame, scale(side, offset)), [0.06, height, 0.05], WINDOW_FRAME_COLOR, yaw);
    }
    for (const y of [0, height - 0.06]) {
      mesh.box(add(frame, up(y)), [width, 0.06, 0.05], WINDOW_FRAME_COLOR, yaw);
    }
  });
}

function buildShelf(mesh: MeshBuilder, { at, size: [width, height, depth], rows, color, yaw }: ShelfItem): void {
  const side = sideOf(yaw);
  const back = add(at, scale(directionOf(yaw), -depth / 2 + 0.01));
  mesh.box(back, [width, height, 0.02], SHELF_BACK_COLOR, yaw);
  for (let i = 0; i <= rows; i++) {
    const y = (height * i) / rows - (i > 0 ? 0.03 : 0);
    mesh.box(add(at, up(y)), [width, 0.03, depth], color, yaw);
  }
  for (const end of [-1, 1]) {
    mesh.box(add(at, scale(side, (end * width) / 2)), [0.03, height, depth], color, yaw);
  }
}

function buildRoundTable(mesh: MeshBuilder, { at, radius, height, color }: RoundTableItem): void {
  mesh.tube(add(at, up(height - 0.04)), add(at, up(height)), radius, radius, color, { segments: 48 });
  for (const i of [-1, 1]) {
    for (const k of [-1, 1]) {
      const leg = add(at, [i * radius * 0.6, 0, k * radius * 0.6]);
      mesh.tube(leg, add(leg, up(height - 0.04)), 0.025, 0.025, TABLE_LEG_COLOR, { segments: 8 });
    }
  }
}

function buildTable(mesh: MeshBuilder, { at, size: [width, height, depth], color, yaw }: TableItem): void {
  const legHeight = height - 0.04;
  mesh.box(add(at, up(legHeight)), [width, 0.04, depth], color, yaw);
  for (const i of [-1, 1]) {
    for (const k of [-1, 1]) {
      const aside = scale(sideOf(yaw), i * (width / 2 - 0.05));
      const ahead = scale(directionOf(yaw), k * (depth / 2 - 0.05));
      mesh.box(add(at, add(aside, ahead)), [0.05, legHeight, 0.05], TABLE_LEG_COLOR, yaw);
    }
  }
}

function buildCounter(mesh: MeshBuilder, { at, size: [width, height, depth], color, yaw }: CounterItem): void {
  const bodyHeight = height - 0.05;
  const bodyDepth = depth * COUNTER_BODY_RATIO;
  // 本体は、天板の店員側の端にそろえる
  const body = add(at, scale(directionOf(yaw), (bodyDepth - depth) / 2));
  mesh.box(body, [width, bodyHeight, bodyDepth], color, yaw);
  mesh.box(add(at, up(bodyHeight)), [width, 0.05, depth], color, yaw);
}

function buildStool(mesh: MeshBuilder, { at, seat, color }: StoolItem): void {
  const cushion = add(at, up(seat - 0.06));
  mesh.tube(cushion, add(at, up(seat)), 0.18, 0.18, color);
  mesh.tube(add(at, up(0.03)), cushion, 0.035, 0.035, STOOL_LEG_COLOR);
  mesh.tube(at, add(at, up(0.03)), 0.2, 0.2, STOOL_LEG_COLOR);
}

function buildChair(mesh: MeshBuilder, { at, seat, color, yaw }: ChairItem): void {
  const forward = directionOf(yaw);
  const side = sideOf(yaw);
  const from = (aside: number, ahead: number, y = 0): Vec3 =>
    add(at, add(add(scale(side, aside), scale(forward, ahead)), up(y)));
  mesh.box(from(0, 0, seat - 0.05), [0.44, 0.05, 0.44], color, yaw);
  for (const i of [-0.2, 0.2]) {
    for (const k of [-0.2, 0.2]) mesh.box(from(i, k), [0.04, seat - 0.05, 0.04], color, yaw);
  }
  mesh.box(from(0, -0.21, seat), [0.44, 0.45, 0.04], color, yaw);
}

function buildCharacter(
  mesh: MeshBuilder,
  item: CharacterItem,
  characters: Record<string, Character>,
): void {
  const character = findById(characters, item.character);
  if (!character) throw new Error(`人形のデータがありません: ${item.character}`);
  const fail = (message: string): never => {
    throw new Error(`${item.character} の人形: ${message}`);
  };

  if (character.kind === "bird") {
    if (item.hands || item.seat !== undefined || item.foot !== undefined) {
      fail("鳥の人形では hands / seat / foot を使えません");
    }
    const pose = findById(character.poses, item.pose) ?? fail(`ポーズがありません: ${item.pose}`);
    buildBird(mesh, character, pose, item);
    return;
  }
  const pose = findById(character.poses, item.pose) ?? fail(`ポーズがありません: ${item.pose}`);
  if (pose.type !== "chair" && (item.seat !== undefined || item.foot !== undefined)) {
    fail("seat / foot は、椅子に座るポーズだけで使えます");
  }
  buildHumanoid(mesh, character, pose, item);
}

export function buildItem(
  mesh: MeshBuilder,
  item: Item,
  characters: Record<string, Character>,
): void {
  switch (item.type) {
    case "box":
      return mesh.box(item.at, item.size, item.color, item.yaw);
    case "cylinder":
      return mesh.tube(item.at, add(item.at, up(item.height)), item.radius, item.radius, item.color);
    case "ball":
      return mesh.ball(item.at, item.radius, item.color);
    case "window":
      return buildWindow(mesh, item);
    case "shelf":
      return buildShelf(mesh, item);
    case "round_table":
      return buildRoundTable(mesh, item);
    case "table":
      return buildTable(mesh, item);
    case "counter":
      return buildCounter(mesh, item);
    case "chair":
      return buildChair(mesh, item);
    case "stool":
      return buildStool(mesh, item);
    case "character":
      return buildCharacter(mesh, item, characters);
  }
}
