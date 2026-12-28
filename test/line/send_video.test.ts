import { mkdtempSync, rmSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildVideoMessages, parseVideoArgs } from "../../src/line/send_video";

const VIDEO = "https://example.com/v.mp4";
const VIDEO_PREVIEW = "https://example.com/v.jpg";
const IMAGE = "https://example.com/i.png";
const IMAGE_PREVIEW = "https://example.com/i_small.png";
const ARGS = [VIDEO, VIDEO_PREVIEW, IMAGE, IMAGE_PREVIEW, "tmp/line_message.txt"];

describe("parseVideoArgs", () => {
  it("表示順に並んだ URL と本文ファイルを読み取る", () => {
    expect(parseVideoArgs(ARGS)).toEqual({
      videoUrl: VIDEO,
      videoPreviewUrl: VIDEO_PREVIEW,
      imageUrl: IMAGE,
      imagePreviewUrl: IMAGE_PREVIEW,
      messageFilePath: "tmp/line_message.txt",
    });
  });

  it.each([[[]], [ARGS.slice(0, 4)], [[...ARGS, "extra"]], [["", ...ARGS.slice(1)]]])(
    "過不足のある引数を拒否する: %j",
    (args) => {
      expect(() => parseVideoArgs(args)).toThrow(/指定してください/);
    },
  );

  it("https でない URL を拒否する", () => {
    expect(() => parseVideoArgs([VIDEO, "tmp/v.jpg", ...ARGS.slice(2)])).toThrow(/https の URL/);
  });

  it("動画と画像の取り違えを拒否する", () => {
    expect(() => parseVideoArgs([IMAGE, ...ARGS.slice(1)])).toThrow(/1つ目には動画/);
    expect(() => parseVideoArgs([VIDEO, VIDEO, ...ARGS.slice(2)])).toThrow(/画像の URL/);
  });
});

describe("buildVideoMessages", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), "send_video-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("動画 → 画像 → 本文の順に並べ、本文の改行を保つ", () => {
    const messageFilePath = path.join(dir, "message.txt");
    writeFileSync(messageFilePath, "一行目\n二行目");
    expect(buildVideoMessages(parseVideoArgs([...ARGS.slice(0, 4), messageFilePath]))).toEqual([
      { type: "video", originalContentUrl: VIDEO, previewImageUrl: VIDEO_PREVIEW },
      { type: "image", originalContentUrl: IMAGE, previewImageUrl: IMAGE_PREVIEW },
      { type: "text", text: "一行目\n二行目" },
    ]);
  });

  it("本文を読めなければ、送信の前に失敗する", () => {
    const args = parseVideoArgs([...ARGS.slice(0, 4), path.join(dir, "none.txt")]);
    expect(() => buildVideoMessages(args)).toThrow(/読み込めませんでした/);
  });
});
