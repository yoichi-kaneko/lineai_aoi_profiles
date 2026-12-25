import { MeshBuilder, type Triangle } from "./mesh";
import { buildItem, buildShell } from "./parts";
import type { Camera } from "./renderer";
import {
  type Character,
  type CharacterItem,
  type Item,
  type Library,
  type Room,
  type Scene,
  findById,
} from "./schema";
import { type Vec3, cross, directionOf, dot, sub } from "./vec";

/** 部品だけを三角形にする（人形を1体ずつ見せるときなど） */
export function buildItems(items: Item[], characters: Record<string, Character>): Triangle[] {
  const mesh = new MeshBuilder();
  for (const item of items) buildItem(mesh, item, characters);
  return mesh.triangles;
}

/** 部屋と、その場面だけの部品を三角形にする */
export function buildRoom(
  room: Room,
  characters: Record<string, Character>,
  extraItems: Item[] = [],
): Triangle[] {
  const mesh = new MeshBuilder();
  buildShell(mesh, room.shell);
  for (const item of [...room.items, ...extraItems]) buildItem(mesh, item, characters);
  return mesh.triangles;
}

/** 全ての部屋を三角形にする。1つでも作れなければ、部屋の名前を添えて失敗する */
export function buildRooms({ rooms, characters }: Library): Record<string, Triangle[]> {
  return Object.fromEntries(
    Object.entries(rooms).map(([id, room]) => {
      try {
        return [id, buildRoom(room, characters)];
      } catch (error) {
        throw new Error(`${id}.json: ${error instanceof Error ? error.message : String(error)}`);
      }
    }),
  );
}

export interface CameraAngle {
  /** 人形の名前 */
  character: string;
  /** `cameraAngleOf` の値 */
  angle: number | null;
}

/**
 * 人形の体の正面から見て、カメラが水平方向に何度の位置にあるか（0〜180の整数）。
 * 0 が正面、90 が真横、180 が真後ろで、左右は区別しない。
 * カメラが人形の真上か真下にあるときは、方向が決まらないため null を返す。
 */
export function cameraAngleOf(
  { at, yaw }: Pick<CharacterItem, "at" | "yaw">,
  cameraPos: Vec3,
): number | null {
  const [x, , z] = sub(cameraPos, at);
  if (Math.hypot(x, z) < 1e-6) return null;
  const forward = directionOf(yaw);
  const toCamera: Vec3 = [x, 0, z];
  const radians = Math.atan2(Math.abs(cross(forward, toCamera)[1]), dot(forward, toCamera));
  return Math.round((radians * 180) / Math.PI);
}

export interface BuiltScene {
  triangles: Triangle[];
  camera: Camera;
  /** 場面に置いた人形の説明。同じ人形を何体置いても1つにまとめる */
  legends: string[];
  /** 置いた人形ごとのカメラ方向。部屋の人形、場面の人形の順に、置いた数だけ並べる */
  cameraAngles: CameraAngle[];
}

/** 場面が指す部屋・カメラ・人形を引き当て、描画できる形にする */
export function buildScene(scene: Scene, { rooms, characters }: Library): BuiltScene {
  const room = typeof scene.room === "string" ? findById(rooms, scene.room) : scene.room;
  if (!room) throw new Error(`部屋のデータがありません: ${scene.room}`);

  let camera: Camera | undefined;
  if (typeof scene.camera === "string") {
    camera = findById(room.cameras, scene.camera);
    if (!camera) {
      const roomName = typeof scene.room === "string" ? scene.room : room.label;
      const names = Object.keys(room.cameras).join(" / ") || "なし";
      throw new Error(`${roomName} にカメラがありません: ${scene.camera}（使える名前: ${names}）`);
    }
  } else {
    camera = scene.camera;
  }

  const triangles = buildRoom(room, characters, scene.items);
  const placed = [...room.items, ...scene.items].flatMap((item) =>
    item.type === "character" ? [item] : [],
  );
  return {
    triangles,
    camera,
    legends: [...new Set(placed.map(({ character }) => character))].map(
      (id) => characters[id].legend,
    ),
    cameraAngles: placed.map((item) => ({
      character: item.character,
      angle: cameraAngleOf(item, camera.pos),
    })),
  };
}
