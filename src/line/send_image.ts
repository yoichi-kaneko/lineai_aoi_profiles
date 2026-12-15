import { parseArgs, readMessageText, runPushCli } from "./client";

async function main() {
  const { destination, remaining } = parseArgs(process.argv.slice(2));
  const originalContentUrl = remaining[0];
  const previewImageUrl = remaining[1];
  const messageFilePath = remaining[2];

  if (!originalContentUrl || !previewImageUrl || !messageFilePath) {
    console.error(
      "使用方法: npx tsx src/line/send_image.ts [--destination user|group|both] <originalContentUrl> <previewImageUrl> <messageFilePath>"
    );
    console.error(
      '例: npx tsx src/line/send_image.ts "https://example.com/image.jpg" "https://example.com/preview.jpg" "tmp/line_message.txt"'
    );
    process.exit(1);
  }

  await runPushCli(destination, () => [
    { type: "image", originalContentUrl, previewImageUrl },
    { type: "text", text: readMessageText(messageFilePath) },
  ]);
}

main().catch((error: unknown) => {
  console.error("エラーが発生しました:", error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
