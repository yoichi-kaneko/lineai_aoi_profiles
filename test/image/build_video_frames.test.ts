import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "fs";
import os from "os";
import path from "path";
import sharp from "sharp";
import {
  type FrameOptions,
  type FramePaths,
  buildVideoFrames,
  litLevelAt,
  parseArgs,
  parseKeep,
} from "../../src/image/build_video_frames";

const OPTIONS: FrameOptions = { cropTop: 40, darkUntil: 500, keep: [] };

describe("parseArgs", () => {
  it("画像パスと指定を解釈し、--keep は繰り返せる", () => {
    expect(
      parseArgs([
        "tmp/a.png",
        "--crop-top",
        "40",
        "--dark-until",
        "510",
        "--keep",
        "285,535,130,125",
        "--keep",
        "1272,585,90,78",
      ]),
    ).toEqual({
      imagePath: "tmp/a.png",
      cropTop: 40,
      darkUntil: 510,
      keep: [
        { cx: 285, cy: 535, rx: 130, ry: 125 },
        { cx: 1272, cy: 585, rx: 90, ry: 78 },
      ],
    });
  });

  it("--crop-top は 0 も受け付ける", () => {
    expect(parseArgs(["a.png", "--crop-top", "0", "--dark-until", "510"]).cropTop).toBe(0);
  });

  it.each([
    [["--crop-top", "40", "--dark-until", "510"], /画像パス/],
    [["a.png", "b.png", "--crop-top", "40", "--dark-until", "510"], /画像パス/],
    [["a.png", "--dark-until", "510"], /--crop-top/],
    [["a.png", "--crop-top", "40"], /--dark-until/],
    [["a.png", "--crop-top", "--dark-until", "510"], /--crop-top の値/],
    [["a.png", "--crop-top", "40", "--dark-until"], /--dark-until の値/],
    [["a.png", "--crop-top", "4.5", "--dark-until", "510"], /整数/],
    [["a.png", "--crop-top", "-1", "--dark-until", "510"], /整数/],
    [["a.png", "--crop-top", "40", "--dark-until", "510", "--out", "x"], /不明なオプション/],
  ])("不正な引数を拒否する: %j", (args, message) => {
    expect(() => parseArgs(args)).toThrow(message);
  });
});

describe("parseKeep", () => {
  it("空白を含む指定も解釈する", () => {
    expect(parseKeep("10, 20, 30, 40")).toEqual({ cx: 10, cy: 20, rx: 30, ry: 40 });
  });

  it.each(["10,20,30", "10,20,30,40,50", "10,20,,40", "a,20,30,40", "10,20,0,40", "10,20,30,-1"])(
    "不正な指定を拒否する: %s",
    (value) => {
      expect(() => parseKeep(value)).toThrow(/--keep/);
    },
  );
});

describe("litLevelAt", () => {
  it("天井は闇にし、客席へ向かって明るさを戻す", () => {
    expect(litLevelAt(0, 0, OPTIONS)).toBe(0);
    expect(litLevelAt(0, 500, OPTIONS)).toBe(0);
    const middle = litLevelAt(0, 580, OPTIONS);
    const floor = litLevelAt(0, 660, OPTIONS);
    expect(middle).toBeGreaterThan(0);
    expect(middle).toBeLessThan(floor);
    expect(litLevelAt(0, 1000, OPTIONS)).toBe(floor);
  });

  it("楕円の中は、天井の高さでも客席と同じ明るさを残し、離れると闇に戻す", () => {
    const options = { ...OPTIONS, keep: [{ cx: 300, cy: 300, rx: 100, ry: 50 }] };
    const floor = litLevelAt(0, 1000, options);
    expect(litLevelAt(300, 300, options)).toBe(floor);
    expect(litLevelAt(300, 340, options)).toBeGreaterThan(0);
    expect(litLevelAt(300, 400, options)).toBe(0);
    expect(litLevelAt(500, 300, options)).toBe(0);
  });
});

describe("buildVideoFrames", () => {
  let dir: string;
  let source: string;
  let output: FramePaths;

  /** 元の画像の y 座標が、そのまま画素の値から読み取れる縦のグラデーション */
  async function writeGradient(width: number, height: number): Promise<void> {
    const data = Buffer.alloc(width * height * 3);
    for (let y = 0; y < height; y++) {
      data.fill(Math.floor(y / 4), y * width * 3, (y + 1) * width * 3);
    }
    await sharp(data, { raw: { width, height, channels: 3 } }).png().toFile(source);
  }

  async function pixel(file: string, x: number, y: number): Promise<number[]> {
    const region = sharp(file).extract({ left: x, top: y, width: 1, height: 1 });
    return [...(await region.raw().toBuffer())];
  }

  beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), "build_video_frames-"));
    source = path.join(dir, "source.png");
    output = { startPath: path.join(dir, "start.png"), endPath: path.join(dir, "end.png") };
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("末尾は指定した位置で 16:9 に切り抜き、先頭は同じ大きさで天井だけを暗くする", async () => {
    await writeGradient(1536, 1024);
    await buildVideoFrames(source, output, {
      ...OPTIONS,
      keep: [{ cx: 300, cy: 300, rx: 100, ry: 100 }],
    });

    for (const file of [output.startPath, output.endPath]) {
      const { width, height, channels } = await sharp(file).metadata();
      expect({ width, height, channels }).toEqual({ width: 1536, height: 864, channels: 3 });
    }
    // 切り抜き後の y=0 は、元の画像の y=40
    expect(await pixel(output.endPath, 0, 0)).toEqual([10, 10, 10]);
    expect(await pixel(output.endPath, 0, 863)).toEqual([225, 225, 225]);

    const ceiling = await pixel(output.startPath, 1000, 260);
    expect(ceiling).toEqual([7, 10, 30]);
    // --keep の座標は元の画像のもの（y=300）で、切り抜き後は y=260 に当たる
    expect(await pixel(output.startPath, 300, 260)).not.toEqual(ceiling);
    const [floorStart] = await pixel(output.startPath, 1000, 800);
    const [floorEnd] = await pixel(output.endPath, 1000, 800);
    expect(floorStart).toBeGreaterThan(ceiling[0]);
    expect(floorStart).toBeLessThan(floorEnd);
  });

  it("切り抜ける範囲を超える --crop-top と、画像の外の --dark-until を拒否する", async () => {
    await writeGradient(1536, 1024);
    await expect(buildVideoFrames(source, output, { ...OPTIONS, cropTop: 161 })).rejects.toThrow(
      /0〜160/,
    );
    for (const darkUntil of [0, 1024]) {
      await expect(buildVideoFrames(source, output, { ...OPTIONS, darkUntil })).rejects.toThrow(
        /--dark-until/,
      );
    }
  });

  it("16:9 より横長の画像を拒否する", async () => {
    await writeGradient(400, 200);
    await expect(
      buildVideoFrames(source, output, { cropTop: 0, darkUntil: 100, keep: [] }),
    ).rejects.toThrow(/横長/);
  });
});
