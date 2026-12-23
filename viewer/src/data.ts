import {
  type Library,
  idFromFileName,
  parseCharacter,
  parseRoom,
} from "../../src/blockout/schema";

const roomFiles = import.meta.glob<unknown>("../../assets/blockout/rooms/*.json", {
  eager: true,
  import: "default",
});
const characterFiles = import.meta.glob<unknown>("../../assets/blockout/characters/*.json", {
  eager: true,
  import: "default",
});

function parseFiles<T>(
  files: Record<string, unknown>,
  parse: (value: unknown, path: string) => T,
): Record<string, T> {
  return Object.fromEntries(
    Object.entries(files).map(([filePath, value]) => {
      const id = idFromFileName(filePath);
      return [id, parse(value, `${id}.json`)];
    }),
  );
}

/** 碧衣が使う CLI と同じデータを、同じ検証を通して読み込む */
export function loadLibrary(): Library {
  return {
    rooms: parseFiles(roomFiles, parseRoom),
    characters: parseFiles(characterFiles, parseCharacter),
  };
}
