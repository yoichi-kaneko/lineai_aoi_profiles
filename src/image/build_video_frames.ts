import sharp from "sharp";
import { resolveInputPath, resolveOutputPath } from "./plot_locations";

/** 出力先。tmp/ の一時ファイルは固定名とし、実行の直列化に委ねる */
const START_FRAME_PATH = "tmp/video_frame_start.png";
const END_FRAME_PATH = "tmp/video_frame_end.png";

/** 投影前のドームの天井の色（濃紺） */
const DARK_COLOR = [7, 10, 30] as const;
/** 客席や人物に残す明るさ（1 が元の画像） */
const LIT_LEVEL = 0.6;
/** 天井の闇から客席の明るさへ移る幅（px） */
const FADE_HEIGHT = 160;

/** 暗くせずに残す楕円。座標は元の画像のもの */
export interface KeepEllipse {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

export interface FrameOptions {
  /** 上端から削る高さ。残りは下端から削る */
  cropTop: number;
  /** ここより上を、投影前の闇にする（元の画像の y 座標） */
  darkUntil: number;
  keep: KeepEllipse[];
}

export interface FramePaths {
  startPath: string;
  endPath: string;
}

export interface ParsedArgs extends FrameOptions {
  imagePath: string;
}

function smoothstep(value: number): number {
  const p = Math.min(1, Math.max(0, value));
  return p * p * (3 - 2 * p);
}

/** 元の画像の座標 (x, y) に、どれだけ明るさを残すか（0 は完全な闇） */
export function litLevelAt(x: number, y: number, options: FrameOptions): number {
  const floor = smoothstep((y - options.darkUntil) / FADE_HEIGHT);
  const kept = options.keep.map(({ cx, cy, rx, ry }) =>
    smoothstep((1.25 - Math.hypot((x - cx) / rx, (y - cy) / ry)) / 0.5),
  );
  return LIT_LEVEL * Math.max(floor, ...kept);
}

export function parseKeep(value: string): KeepEllipse {
  const parts = value.split(",").map((part) => part.trim());
  const [cx, cy, rx, ry] = parts.map(Number);
  if (
    parts.length !== 4 ||
    parts.some((part) => part === "" || !Number.isFinite(Number(part))) ||
    rx <= 0 ||
    ry <= 0
  ) {
    throw new Error(`--keep は "中心x,中心y,横の半径,縦の半径" で指定してください: ${value}`);
  }
  return { cx, cy, rx, ry };
}

function parseInteger(name: string, value: string): number {
  if (!/^\d+$/.test(value)) throw new Error(`${name} は0以上の整数で指定してください: ${value}`);
  return Number(value);
}

export function parseArgs(args: string[]): ParsedArgs {
  const positional: string[] = [];
  const keep: KeepEllipse[] = [];
  let cropTop: number | undefined;
  let darkUntil: number | undefined;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith("--")) {
      positional.push(arg);
      continue;
    }
    if (!["--crop-top", "--dark-until", "--keep"].includes(arg)) {
      throw new Error(`不明なオプションです: ${arg}`);
    }
    const value = args[++i];
    if (value === undefined || value.startsWith("--")) {
      throw new Error(`${arg} の値を指定してください`);
    }
    if (arg === "--keep") keep.push(parseKeep(value));
    else if (arg === "--crop-top") cropTop = parseInteger(arg, value);
    else darkUntil = parseInteger(arg, value);
  }

  if (positional.length !== 1) throw new Error("画像パスを1つ指定してください");
  if (cropTop === undefined) throw new Error("--crop-top を指定してください");
  if (darkUntil === undefined) throw new Error("--dark-until を指定してください");
  return { imagePath: positional[0], cropTop, darkUntil, keep };
}

/** 動画の末尾のフレーム（16:9 に切り抜いた元の画像）と、先頭のフレーム（投影前）を作る */
export async function buildVideoFrames(
  imagePath: string,
  output: FramePaths,
  options: FrameOptions,
): Promise<void> {
  const { width, height } = await sharp(imagePath).metadata();
  const cropHeight = Math.round((width * 9) / 16);
  const maxTop = height - cropHeight;
  if (maxTop < 0) throw new Error("16:9 より横長の画像には対応していません");
  if (options.cropTop > maxTop) {
    throw new Error(`--crop-top は 0〜${maxTop} で指定してください`);
  }
  if (!(options.darkUntil > 0 && options.darkUntil < height)) {
    throw new Error(`--dark-until は 1〜${height - 1} で指定してください`);
  }

  const cropped = sharp(imagePath)
    .extract({ left: 0, top: options.cropTop, width, height: cropHeight })
    .removeAlpha();
  await cropped.clone().png().toFile(output.endPath);

  const { data, info } = await cropped.raw().toBuffer({ resolveWithObject: true });
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      const level = litLevelAt(x, y + options.cropTop, options);
      const offset = (y * info.width + x) * info.channels;
      for (let c = 0; c < 3; c++) {
        data[offset + c] = DARK_COLOR[c] + level * (data[offset + c] - DARK_COLOR[c]);
      }
    }
  }
  await sharp(data, { raw: info }).png().toFile(output.startPath);
}

async function main() {
  let parsed: ParsedArgs;
  try {
    parsed = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    console.error(
      '使用方法: pnpm exec tsx src/image/build_video_frames.ts <画像パス> --crop-top <px> --dark-until <y> [--keep "cx,cy,rx,ry"]...',
    );
    process.exit(1);
  }

  const output: FramePaths = {
    startPath: resolveOutputPath(START_FRAME_PATH),
    endPath: resolveOutputPath(END_FRAME_PATH),
  };
  await buildVideoFrames(resolveInputPath(parsed.imagePath), output, parsed);
  console.log(JSON.stringify(output));
}

const isDirectRun = !!process.argv[1] && process.argv[1].endsWith("build_video_frames.ts");

if (isDirectRun) {
  main().catch((error) => {
    console.error("エラーが発生しました:", error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
