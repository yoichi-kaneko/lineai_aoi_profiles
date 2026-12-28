import dotenv from "dotenv";
import { resolve } from "path";
import { fileURLToPath } from "url";
import { v2 as cloudinary } from "cloudinary";
import sharp from "sharp";
import { resolveInputPath, resolveOutputPath } from "../image/plot_locations";

// src/cloudinary/ -> src/ -> project root
const __dirname = fileURLToPath(new URL(".", import.meta.url));
dotenv.config({ path: resolve(__dirname, "../../.env"), quiet: true });

/** 品質の確認に使う静止画の一覧。tmp/ の一時ファイルは固定名とし、実行の直列化に委ねる */
const CHECK_SHEET_PATH = "tmp/video_check.png";
const CHECK_COLUMNS = 2;
const CHECK_TILE_WIDTH = 768;
const CHECK_TILE_HEIGHT = 432;
/** LINE のプレビュー画像（1MB まで）の幅。動画と同じ大きさにする */
const PREVIEW_WIDTH = 1280;
const UPLOAD_TIMEOUT_MS = 120_000;
const FETCH_TIMEOUT_MS = 30_000;

/** 品質の確認で見る時刻（秒）。最後の1つは、動画の終わりの直前にする */
export function checkOffsets(durationSec: number): number[] {
  if (!(durationSec > 7.1)) throw new Error(`動画が短すぎます: ${durationSec}秒`);
  return [0.5, 2.5, 3.5, 5, 7, Number((durationSec - 0.1).toFixed(2))];
}

/** 静止画を、左上から右へ、時刻の順に並べた1枚にする */
export async function buildCheckSheet(frames: Buffer[], outputPath: string): Promise<void> {
  const tiles = await Promise.all(
    frames.map((frame) =>
      sharp(frame).resize(CHECK_TILE_WIDTH, CHECK_TILE_HEIGHT, { fit: "contain" }).png().toBuffer(),
    ),
  );
  await sharp({
    create: {
      width: CHECK_TILE_WIDTH * CHECK_COLUMNS,
      height: CHECK_TILE_HEIGHT * Math.ceil(tiles.length / CHECK_COLUMNS),
      channels: 3,
      background: "black",
    },
  })
    .composite(
      tiles.map((input, i) => ({
        input,
        left: (i % CHECK_COLUMNS) * CHECK_TILE_WIDTH,
        top: Math.floor(i / CHECK_COLUMNS) * CHECK_TILE_HEIGHT,
      })),
    )
    .png()
    .toFile(outputPath);
}

/** 動画の指定した時刻を、静止画（JPEG）として取り出す URL */
export function stillUrl(publicId: string, offsetSec: number, width: number): string {
  return cloudinary.url(publicId, {
    resource_type: "video",
    format: "jpg",
    secure: true,
    transformation: [{ start_offset: String(offsetSec) }, { width, crop: "scale" }],
  });
}

async function fetchStill(url: string): Promise<Buffer> {
  const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`静止画を取り出せませんでした（HTTP ${response.status}）`);
  return Buffer.from(await response.arrayBuffer());
}

/** アップロードの応答のうち、この CLI が使う項目 */
export interface UploadedVideo {
  public_id: string;
  duration: number;
  eager?: { secure_url?: string }[];
}

export interface VideoDelivery {
  videoUrl: string;
  previewUrl: string;
  durationSec: number;
  checkSheetPath: string;
}

/**
 * アップロードした動画から、LINE へ渡す URL と、品質の確認に使う静止画の一覧を用意する。
 * 失敗しても動画は Cloudinary に残るため、どの動画かが分かるように public_id をエラーに残す。
 */
export async function prepareDelivery(
  uploaded: UploadedVideo,
  checkSheetPath: string,
): Promise<VideoDelivery> {
  const { public_id: publicId, duration: durationSec } = uploaded;
  try {
    const videoUrl = uploaded.eager?.[0]?.secure_url;
    if (!videoUrl) throw new Error("音を外した動画の URL を得られませんでした");

    const previewUrl = stillUrl(publicId, Number((durationSec - 0.5).toFixed(2)), PREVIEW_WIDTH);
    const [frames] = await Promise.all([
      Promise.all(
        checkOffsets(durationSec).map((offset) =>
          fetchStill(stillUrl(publicId, offset, CHECK_TILE_WIDTH)),
        ),
      ),
      // LINE が取りに来る前に、プレビューを Cloudinary 側で作らせておく
      fetchStill(previewUrl),
    ]);
    await buildCheckSheet(frames, checkSheetPath);
    return { videoUrl, previewUrl, durationSec, checkSheetPath };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `動画はアップロードされましたが、確認の準備ができませんでした（Cloudinary の public_id: ${publicId}）: ${reason}`,
      { cause: error },
    );
  }
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`環境変数 ${name} が設定されていません`);
  return value;
}

async function main() {
  const inputPath = process.argv[2];
  if (!inputPath || !inputPath.toLowerCase().endsWith(".mp4")) {
    console.error("使用方法: pnpm exec tsx src/cloudinary/upload_video.ts <動画（.mp4）の相対パス>");
    process.exit(1);
  }

  // 公開の URL になるため、プロジェクトの外のファイルは受け付けない
  const videoPath = resolveInputPath(inputPath);
  const checkSheetPath = resolveOutputPath(CHECK_SHEET_PATH);
  cloudinary.config({
    cloud_name: requireEnv("CLOUDINARY_CLOUD_NAME"),
    api_key: requireEnv("CLOUDINARY_API_KEY"),
    api_secret: requireEnv("CLOUDINARY_API_SECRET"),
  });

  // LINE へ渡す動画からは音を外す。変換はアップロードの中で済ませ、届いた直後から再生できるようにする
  const assetFolder = process.env.CLOUDINARY_IMAGE_ASSET_FOLDER;
  const uploaded = await cloudinary.uploader.upload(videoPath, {
    resource_type: "video",
    timeout: UPLOAD_TIMEOUT_MS,
    eager: [{ transformation: [{ audio_codec: "none" }], format: "mp4" }],
    ...(assetFolder ? { asset_folder: assetFolder } : {}),
  });
  const { public_id, duration, eager } = uploaded;
  const delivery = await prepareDelivery({ public_id, duration, eager }, checkSheetPath);

  // 1行で出力する。tail / head で出力を絞られても URL が欠けないようにするため
  console.log(JSON.stringify(delivery));
}

const isDirectRun = !!process.argv[1] && process.argv[1].endsWith("upload_video.ts");

if (isDirectRun) {
  main().catch((error) => {
    // Cloudinary SDK の例外は Error ではなく、message を持つオブジェクトのことがある
    const message = (error as { message?: unknown } | null)?.message;
    console.error("エラーが発生しました:", typeof message === "string" ? message : String(error));
    process.exit(1);
  });
}
