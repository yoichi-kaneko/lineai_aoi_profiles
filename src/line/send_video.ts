import type { messagingApi } from "@line/bot-sdk";
import { parseArgs, readMessageText, runPushCli } from "./client";

export interface VideoMessageArgs {
  videoUrl: string;
  videoPreviewUrl: string;
  imageUrl: string;
  imagePreviewUrl: string;
  messageFilePath: string;
}

/** 位置引数を読み取る。URL の渡し間違いは、送信の前にここで止める */
export function parseVideoArgs(args: string[]): VideoMessageArgs {
  if (args.length !== 5 || args.some((arg) => !arg)) {
    throw new Error("動画・動画のプレビュー・画像・画像のプレビューの URL と、本文ファイルのパスを指定してください");
  }
  const [videoUrl, videoPreviewUrl, imageUrl, imagePreviewUrl, messageFilePath] = args;
  for (const url of [videoUrl, videoPreviewUrl, imageUrl, imagePreviewUrl]) {
    if (!url.startsWith("https://")) throw new Error(`https の URL を指定してください: ${url}`);
  }
  if (!videoUrl.endsWith(".mp4")) {
    throw new Error(`1つ目には動画（.mp4）の URL を指定してください: ${videoUrl}`);
  }
  for (const url of [videoPreviewUrl, imageUrl, imagePreviewUrl]) {
    if (url.endsWith(".mp4")) throw new Error(`2〜4つ目には画像の URL を指定してください: ${url}`);
  }
  return { videoUrl, videoPreviewUrl, imageUrl, imagePreviewUrl, messageFilePath };
}

/** 表示順（動画 → 画像 → 本文）に並べる */
export function buildVideoMessages(args: VideoMessageArgs): messagingApi.Message[] {
  return [
    {
      type: "video",
      originalContentUrl: args.videoUrl,
      previewImageUrl: args.videoPreviewUrl,
    },
    {
      type: "image",
      originalContentUrl: args.imageUrl,
      previewImageUrl: args.imagePreviewUrl,
    },
    { type: "text", text: readMessageText(args.messageFilePath) },
  ];
}

async function main() {
  const { destination, remaining } = parseArgs(process.argv.slice(2));
  let parsed: VideoMessageArgs;
  try {
    parsed = parseVideoArgs(remaining);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    console.error(
      "使用方法: pnpm exec tsx src/line/send_video.ts [--destination user|group|both] <videoUrl> <videoPreviewUrl> <imageUrl> <imagePreviewUrl> <messageFilePath>",
    );
    process.exit(1);
  }
  await runPushCli(destination, () => buildVideoMessages(parsed));
}

const isDirectRun = !!process.argv[1] && process.argv[1].endsWith("send_video.ts");

if (isDirectRun) {
  main().catch((error: unknown) => {
    console.error("エラーが発生しました:", error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
