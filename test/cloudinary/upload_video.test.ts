import { existsSync, mkdtempSync, rmSync } from "fs";
import os from "os";
import path from "path";
import { v2 as cloudinary } from "cloudinary";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildCheckSheet,
  checkOffsets,
  prepareDelivery,
  stillUrl,
} from "../../src/cloudinary/upload_video";

describe("checkOffsets", () => {
  it("最後の1つを、動画の終わりの直前にする", () => {
    expect(checkOffsets(10)).toEqual([0.5, 2.5, 3.5, 5, 7, 9.9]);
    expect(checkOffsets(9.96).at(-1)).toBe(9.86);
  });

  it.each([5, 7, 0, Number.NaN])("余韻まで届かない長さを拒否する: %s", (duration) => {
    expect(() => checkOffsets(duration)).toThrow(/動画が短すぎます/);
  });
});

describe("stillUrl", () => {
  it("時刻と幅を指定した、動画の静止画の URL を作る", () => {
    cloudinary.config({ cloud_name: "demo" });
    expect(stillUrl("abc", 9.5, 1280)).toMatch(
      /^https:\/\/res\.cloudinary\.com\/demo\/video\/upload\/so_9\.5\/c_scale,w_1280\/(v1\/)?abc\.jpg/,
    );
  });
});

describe("buildCheckSheet", () => {
  it("左上から右へ、時刻の順に並べる", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "upload_video-"));
    try {
      const levels = [10, 50, 90, 130, 170, 210];
      const frames = await Promise.all(
        levels.map((v) =>
          sharp({ create: { width: 1280, height: 720, channels: 3, background: { r: v, g: v, b: v } } })
            .png()
            .toBuffer(),
        ),
      );
      const output = path.join(dir, "sheet.png");
      await buildCheckSheet(frames, output);

      const { data, info } = await sharp(output).raw().toBuffer({ resolveWithObject: true });
      expect([info.width, info.height]).toEqual([1536, 1296]);
      const centers = levels.map((_, i) => {
        const x = (i % 2) * 768 + 384;
        const y = Math.floor(i / 2) * 432 + 216;
        return data[(y * info.width + x) * info.channels];
      });
      expect(centers).toEqual(levels);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("prepareDelivery", () => {
  const videoUrl = "https://res.cloudinary.com/demo/video/upload/ac_none/abc.mp4";
  const uploaded = { public_id: "abc", duration: 10, eager: [{ secure_url: videoUrl }] };
  const fetchMock = vi.fn<typeof fetch>();
  let dir: string;
  let sheet: string;

  beforeEach(async () => {
    dir = mkdtempSync(path.join(os.tmpdir(), "upload_video-"));
    sheet = path.join(dir, "sheet.png");
    cloudinary.config({ cloud_name: "demo" });
    const still = await sharp({ create: { width: 16, height: 9, channels: 3, background: "white" } })
      .png()
      .toBuffer();
    fetchMock.mockImplementation(async () => new Response(new Uint8Array(still)));
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
    rmSync(dir, { recursive: true, force: true });
  });

  it("LINE へ渡す URL を返し、確認用の一覧を作る", async () => {
    const delivery = await prepareDelivery(uploaded, sheet);
    expect(delivery).toEqual({
      videoUrl,
      previewUrl: stillUrl("abc", 9.5, 1280),
      durationSec: 10,
      checkSheetPath: sheet,
    });
    expect(existsSync(sheet)).toBe(true);
    // 確認用の6枚と、プレビュー
    expect(fetchMock).toHaveBeenCalledTimes(7);
  });

  it("アップロードのあとに失敗したら、理由とともに public_id を残す", async () => {
    fetchMock.mockResolvedValueOnce(new Response("", { status: 503 }));
    await expect(prepareDelivery(uploaded, sheet)).rejects.toThrow(/public_id: abc.*HTTP 503/);
    await expect(prepareDelivery({ ...uploaded, eager: [] }, sheet)).rejects.toThrow(
      /public_id: abc.*URL を得られません/,
    );
    await expect(prepareDelivery({ ...uploaded, duration: 5 }, sheet)).rejects.toThrow(
      /public_id: abc.*動画が短すぎます/,
    );
    expect(existsSync(sheet)).toBe(false);
  });
});
