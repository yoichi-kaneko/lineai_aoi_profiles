import dotenv from "dotenv";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "fs";
import path, { resolve } from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";
import { resolveInputPath, resolveOutputPath } from "../image/plot_locations";
import { hasTimeLeft } from "../util/run_deadline";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const PROJECT_ROOT = resolve(__dirname, "../../");
dotenv.config({ path: resolve(PROJECT_ROOT, ".env"), quiet: true });

const DEFAULT_MODEL = "gemini-omni-1.2-flash";
const VIDEO_ASPECT_RATIO = "16:9" as const;
const VIDEO_RESOLUTION = "720p" as const;
const DEFAULT_DURATION_SEC = 10;
/** 生成の要求から保存までを打ち切る時間。Bash ツールの上限（600秒）の内側に収める */
const DEFAULT_TIMEOUT_MS = 480_000;
const FILE_POLL_INTERVAL_MS = 3_000;
/** 生成のあと、アップロード・確認・本文・送信・引き継ぎの記録のために残しておく時間 */
const DELIVERY_RESERVE_MS = 420_000;
const FILES_API_URL = "https://generativelanguage.googleapis.com/v1beta";

const IMAGE_MIME_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
};

export interface GenerateVideoOptions {
  prompt: string;
  /** 1枚なら元になる画像、2枚なら先頭のフレーム・末尾のフレームの順 */
  imagePaths: string[];
  outputPath: string;
  durationSec?: number;
  timeoutMs?: number;
}

export interface GenerateVideoResult {
  savedPath: string;
  model: string;
  bytes: number;
  /** 生成の要求を送ってから、応答が返るまで */
  generateMs: number;
  /** 応答が返ってから、ファイルを保存し終えるまで */
  downloadMs: number;
}

export function imageMimeType(filePath: string): string {
  const mimeType = IMAGE_MIME_TYPES[path.extname(filePath).toLowerCase()];
  if (!mimeType) throw new Error(`対応していない画像形式です: ${filePath}`);
  return mimeType;
}

/** 応答の URI（`.../files/{id}:download?alt=media`）から、Files API の名前を取り出す */
export function fileNameFromUri(uri: string): string {
  const id = uri.match(/files\/([A-Za-z0-9_-]+)/)?.[1];
  if (!id) throw new Error("生成した動画の参照先を読み取れませんでした");
  return `files/${id}`;
}

/**
 * API が返したエラーの要約を取り出す。SDK の `message` は本文を含まず、
 * キーの誤りや安全性の審査で止まったことが分からないため、応答の本文から読む。
 */
export function describeApiError(error: unknown): string {
  const fallback = error instanceof Error ? error.message : String(error);
  const body = (error as { body?: unknown } | null)?.body;
  if (typeof body !== "string") return fallback;
  try {
    const parsed: unknown = JSON.parse(body);
    const entry = (Array.isArray(parsed) ? parsed[0] : parsed) as {
      error?: { code?: unknown; status?: unknown; message?: unknown };
    } | null;
    const { code, status, message } = entry?.error ?? {};
    if (typeof message !== "string") return fallback;
    return `${[code, status].filter(Boolean).join(" ")}: ${message.slice(0, 500)}`;
  } catch {
    return fallback;
  }
}

/** 生成が打ち切りまで長引いても、便りを届け終えられるだけの時間が残っているか */
export function hasTimeForVideo(env: NodeJS.ProcessEnv, nowMs: number): boolean {
  return hasTimeLeft(env, DEFAULT_TIMEOUT_MS + DELIVERY_RESERVE_MS, nowMs);
}

/**
 * 生成済みの動画を保存する。SDK の `files.download` は、受信の途中で通信が切れたり
 * 中断したりすると、呼び出し側で捕まえられない例外になるため使わない。
 */
async function downloadVideo(
  name: string,
  outputPath: string,
  apiKey: string,
  signal: AbortSignal,
): Promise<void> {
  const response = await fetch(`${FILES_API_URL}/${name}:download?alt=media`, {
    headers: { "x-goog-api-key": apiKey },
    signal,
  });
  if (!response.ok) throw new Error(`動画を取得できませんでした（HTTP ${response.status}）`);
  const video = Buffer.from(await response.arrayBuffer());
  mkdirSync(path.dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, video);
}

export async function generateVideo(options: GenerateVideoOptions): Promise<GenerateVideoResult> {
  const { prompt, imagePaths, outputPath } = options;
  if (imagePaths.length < 1 || imagePaths.length > 2) {
    throw new Error("画像は1枚、または先頭・末尾の2枚を指定してください");
  }
  if (!prompt.trim()) throw new Error("プロンプトが空です");
  const apiKey = process.env.GOOGLE_GEMINI_API_KEY;
  if (!apiKey) throw new Error("環境変数 GOOGLE_GEMINI_API_KEY が設定されていません");
  const model = process.env.GOOGLE_GEMINI_GENERATE_VIDEO_MODEL || DEFAULT_MODEL;

  const ai = new GoogleGenAI({ apiKey });
  const startedAt = Date.now();
  const deadline = startedAt + (options.timeoutMs ?? DEFAULT_TIMEOUT_MS);

  const interaction = await ai.interactions.create(
    {
      model,
      input: [
        ...imagePaths.map((imagePath) => ({
          type: "image" as const,
          data: readFileSync(imagePath).toString("base64"),
          mime_type: imageMimeType(imagePath),
        })),
        { type: "text" as const, text: prompt },
      ],
      // 10秒の動画は inline の目安（4MB）を超えうるため、URI で受け取る
      response_format: {
        type: "video",
        delivery: "uri",
        aspect_ratio: VIDEO_ASPECT_RATIO,
        resolution: VIDEO_RESOLUTION,
        duration: `${options.durationSec ?? DEFAULT_DURATION_SEC}s`,
      },
    },
    // 途中で切れた要求を自動でやり直すと、二重に課金されうる
    { timeout_ms: deadline - startedAt, maxRetries: 0 },
  );
  const generatedAt = Date.now();

  const uri = interaction.output_video?.uri;
  if (!uri) {
    throw new Error(`動画が返りませんでした（status: ${interaction.status}）`);
  }

  const name = fileNameFromUri(uri);
  const signal = AbortSignal.timeout(Math.max(0, deadline - Date.now()));
  try {
    for (;;) {
      const file = await ai.files.get({ name, config: { abortSignal: signal } });
      if (file.state === "ACTIVE") break;
      if (file.state === "FAILED") throw new Error("動画の処理に失敗しました");
      if (Date.now() + FILE_POLL_INTERVAL_MS > deadline) {
        throw new Error("動画の準備が時間内に終わりませんでした");
      }
      await new Promise((done) => setTimeout(done, FILE_POLL_INTERVAL_MS));
    }
    await downloadVideo(name, outputPath, apiKey, signal);
  } catch (error) {
    // 課金は済んでいるため、作り直さずに取り出せるよう、動画の名前を残す
    const reason = signal.aborted
      ? "動画の取得が時間内に終わりませんでした"
      : describeApiError(error);
    throw new Error(
      `生成の応答は返りましたが、動画を保存できませんでした（Files API の名前: ${name}）: ${reason}`,
      { cause: error },
    );
  }

  return {
    savedPath: outputPath,
    model,
    bytes: statSync(outputPath).size,
    generateMs: generatedAt - startedAt,
    downloadMs: Date.now() - generatedAt,
  };
}

export interface ParsedArgs {
  promptPath: string;
  imagePaths: string[];
}

export function parseArgs(args: string[]): ParsedArgs {
  const [promptPath, ...imagePaths] = args;
  if (!promptPath || imagePaths.length < 1 || imagePaths.length > 2) {
    throw new Error("プロンプトファイルと、画像を1枚または2枚（先頭・末尾）指定してください");
  }
  return { promptPath, imagePaths };
}

async function main() {
  let parsed: ParsedArgs;
  try {
    parsed = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    console.error(
      "使用方法: pnpm exec tsx src/gemini/generate_video.ts <プロンプトファイルパス> <画像パス | 先頭の画像パス 末尾の画像パス>",
    );
    process.exit(1);
  }

  // 課金される前に確かめる
  if (!hasTimeForVideo(process.env, Date.now())) {
    throw new Error("モードの制限時間までの残りが少ないため、動画を生成しませんでした");
  }

  // 渡したファイルは外部へ送られるため、プロジェクトの外のファイルは受け付けない
  const result = await generateVideo({
    prompt: readFileSync(resolveInputPath(parsed.promptPath), "utf-8"),
    imagePaths: parsed.imagePaths.map((imagePath) => resolveInputPath(imagePath)),
    outputPath: resolveOutputPath(`tmp/gemini_video_${Date.now()}.mp4`),
  });
  console.log(JSON.stringify(result));
}

const isDirectRun = !!process.argv[1] && process.argv[1].endsWith("generate_video.ts");

if (isDirectRun) {
  main().catch((error) => {
    console.error("エラーが発生しました:", describeApiError(error));
    process.exit(1);
  });
}
