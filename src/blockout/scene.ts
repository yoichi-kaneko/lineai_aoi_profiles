import { MeshBuilder, type Triangle } from "./mesh";
import { buildItem, buildShell } from "./parts";
import type { Camera } from "./renderer";
import { type Character, type Item, type Library, type Room, type Scene, findById } from "./schema";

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

export interface BuiltScene {
  triangles: Triangle[];
  camera: Camera;
  /** 場面に置いた人形の説明。同じ人形を何体置いても1つにまとめる */
  legends: string[];
}

/** 場面が指す部屋・カメラ・人形を引き当て、描画できる形にする */
export function buildScene(scene: Scene, { rooms, characters }: Library): BuiltScene {
  const room = findById(rooms, scene.room);
  if (!room) throw new Error(`部屋のデータがありません: ${scene.room}`);

  let camera: Camera | undefined;
  if (typeof scene.camera === "string") {
    camera = findById(room.cameras, scene.camera);
    if (!camera) {
      const names = Object.keys(room.cameras).join(" / ");
      throw new Error(`${scene.room} にカメラがありません: ${scene.camera}（使える名前: ${names}）`);
    }
  } else {
    camera = scene.camera;
  }

  const triangles = buildRoom(room, characters, scene.items);
  const placed = [...room.items, ...scene.items].flatMap((item) =>
    item.type === "character" ? [item.character] : [],
  );
  return {
    triangles,
    camera,
    legends: [...new Set(placed)].map((id) => characters[id].legend),
  };
}
