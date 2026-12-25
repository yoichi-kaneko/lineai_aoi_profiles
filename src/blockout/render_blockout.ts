import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "fs";
import path, { resolve } from "path";
import { fileURLToPath } from "url";
import sharp from "sharp";
import { FRAME_HEIGHT, FRAME_WIDTH, SUPERSAMPLE, type Frame, renderFrame } from "./renderer";
import { buildScene } from "./scene";
import {
  type Library,
  type Scene,
  idFromFileName,
  parseCharacter,
  parseRoom,
  parseScene,
} from "./schema";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const PROJECT_ROOT = resolve(__dirname, "../../");
export const BLOCKOUT_ASSETS_DIR = resolve(PROJECT_ROOT, "assets/blockout");

export interface ParsedArgs {
  scenePath: string;
  outputPath: string;
}

/** コマンドライン引数を解釈する（場面の JSON と出力 PNG の位置引数2つ） */
export function parseArgs(argv: string[]): ParsedArgs {
  const option = argv.find((arg) => arg.startsWith("--"));
  if (option) throw new Error(`不明なオプションです: ${option}`);
  if (argv.length !== 2) {
    throw new Error("場面の JSON ファイルのパスと、出力 PNG ファイルのパスを指定してください");
  }
  const [scenePath, outputPath] = argv;
  if (path.extname(outputPath).toLowerCase() !== ".png") {
    throw new Error(`出力ファイルは .png で指定してください: ${outputPath}`);
  }
  return { scenePath, outputPath };
}

function readJson(filePath: string): unknown {
  try {
    return JSON.parse(readFileSync(filePath, "utf-8"));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`JSON を読み込めません: ${filePath}（${reason}）`);
  }
}

function loadDirectory<T>(dir: string, parse: (value: unknown, path: string) => T): Record<string, T> {
  const fileNames = readdirSync(dir).filter((name) => name.endsWith(".json")).sort();
  return Object.fromEntries(
    fileNames.map((name) => [idFromFileName(name), parse(readJson(path.join(dir, name)), name)]),
  );
}

function loadCharacters(assetsDir: string): Library["characters"] {
  return loadDirectory(path.join(assetsDir, "characters"), parseCharacter);
}

/** 部屋と人形のデータをすべて読み込む。1つでも不正なら、ファイル名と項目を示して失敗する */
export function loadLibrary(assetsDir: string = BLOCKOUT_ASSETS_DIR): Library {
  return {
    rooms: loadDirectory(path.join(assetsDir, "rooms"), parseRoom),
    characters: loadCharacters(assetsDir),
  };
}

/**
 * 場面を描くのに要るデータを読み込む。部屋を直接書いた場面では `rooms/` を読まず、
 * 使わない部屋のデータの誤りで描画が止まらないようにする。
 */
export function loadLibraryFor(
  scene: Scene,
  assetsDir: string = BLOCKOUT_ASSETS_DIR,
): Library {
  if (typeof scene.room === "string") return loadLibrary(assetsDir);
  return { rooms: {}, characters: loadCharacters(assetsDir) };
}

/** 場面の JSON を読み込む。不正な値は、ファイル名と項目を示して失敗する */
export function loadScene(scenePath: string): Scene {
  return parseScene(readJson(scenePath), path.basename(scenePath));
}

/** シンボリックリンクをたどった実体のパスを返す。まだ無い部分は、そのままつなげる */
function toRealPath(target: string): string {
  if (existsSync(target)) return realpathSync(target);
  // リンク先が無いリンクは、書き込むとリンク先に新しいファイルができてしまう
  if (lstatSync(target, { throwIfNoEntry: false })) {
    throw new Error(`リンク先の無いシンボリックリンクへは出力できません: ${target}`);
  }
  const parent = path.dirname(target);
  return parent === target ? target : path.join(toRealPath(parent), path.basename(target));
}

/**
 * 出力 PNG のパスを解決する。素材や設定資料を誤って上書きしないよう、
 * リポジトリの中では tmp/ 配下だけを許す（リポジトリの外は制限しない）。
 */
export function resolveOutputPath(outputPath: string, root: string = PROJECT_ROOT): string {
  const realRoot = realpathSync(root);
  const realPath = toRealPath(resolve(root, outputPath));
  const isInside = (dir: string) => realPath.startsWith(dir + path.sep);
  if (isInside(realRoot) && !isInside(path.join(realRoot, "tmp"))) {
    throw new Error(`リポジトリの中へ出力するときは、tmp/ 配下を指定してください: ${outputPath}`);
  }
  return realPath;
}

/** 描画結果を PNG のデータにする */
export function encodePng(frame: Frame): Promise<Buffer> {
  return sharp(frame.data, { raw: { width: frame.width, height: frame.height, channels: 4 } })
    .removeAlpha()
    .png()
    .toBuffer();
}

const isDirectRun = !!process.argv[1] && process.argv[1].endsWith("render_blockout.ts");

async function main() {
  let args: ParsedArgs;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    console.error(
      "使用方法: pnpm exec tsx src/blockout/render_blockout.ts <場面のJSONパス> <出力PNGパス>",
    );
    process.exit(1);
  }

  const outputPath = resolveOutputPath(args.outputPath);
  const scene = loadScene(resolve(PROJECT_ROOT, args.scenePath));
  const { triangles, camera, legends, cameraAngles } = buildScene(scene, loadLibraryFor(scene));
  const frame = renderFrame(triangles, camera, {
    width: FRAME_WIDTH,
    height: FRAME_HEIGHT,
    supersample: SUPERSAMPLE,
  });
  mkdirSync(path.dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, await encodePng(frame));
  console.log(JSON.stringify({ savedPath: outputPath, legends, cameraAngles }, null, 2));
}

if (isDirectRun) {
  main().catch((error) => {
    console.error("エラーが発生しました:", error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
