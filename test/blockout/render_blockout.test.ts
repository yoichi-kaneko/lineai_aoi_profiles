import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from "fs";
import os from "os";
import path from "path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { encodePng, parseArgs, resolveOutputPath } from "../../src/blockout/render_blockout";
import { renderFrame } from "../../src/blockout/renderer";

describe("parseArgs", () => {
  it("場面の JSON と出力 PNG の2つを受け取る", () => {
    expect(parseArgs(["scene.json", "out.PNG"])).toEqual({
      scenePath: "scene.json",
      outputPath: "out.PNG",
    });
  });

  it("過不足・不明なオプション・PNG 以外の出力を拒否する", () => {
    expect(() => parseArgs(["scene.json"])).toThrow(/指定してください/);
    expect(() => parseArgs(["scene.json", "out.png", "extra"])).toThrow(/指定してください/);
    expect(() => parseArgs(["scene.json", "out.png", "--force"])).toThrow(/不明なオプション/);
    expect(() => parseArgs(["scene.json", "out.jpg"])).toThrow(/\.png/);
  });
});

describe("resolveOutputPath", () => {
  let workDir: string;
  let root: string;

  beforeEach(() => {
    workDir = realpathSync(mkdtempSync(path.join(os.tmpdir(), "aoi-blockout-")));
    root = path.join(workDir, "repo");
    mkdirSync(path.join(root, "assets"), { recursive: true });
  });

  afterEach(() => {
    rmSync(workDir, { recursive: true, force: true });
  });

  it("リポジトリの外と、リポジトリの tmp/ 配下を許す", () => {
    const outside = path.join(workDir, "drafts", "room.png");
    expect(resolveOutputPath(outside, root)).toBe(outside);
    expect(resolveOutputPath("tmp/room.png", root)).toBe(path.join(root, "tmp", "room.png"));
  });

  it("リポジトリの中の tmp/ 以外は、素材を上書きしないよう拒否する", () => {
    expect(() => resolveOutputPath("assets/base.png", root)).toThrow(/tmp\/ 配下/);
    expect(() => resolveOutputPath("tmp/../base.png", root)).toThrow(/tmp\/ 配下/);
    expect(() => resolveOutputPath("tmpfile.png", root)).toThrow(/tmp\/ 配下/);
  });

  it.skipIf(process.platform === "win32")("外から中を指すリンクも、実体の場所で判断する", () => {
    symlinkSync(path.join(root, "assets"), path.join(workDir, "link"));
    expect(() => resolveOutputPath(path.join(workDir, "link", "base.png"), root)).toThrow(/tmp\/ 配下/);
  });
});

describe("encodePng", () => {
  it("描いた画素をそのまま、透明度の無い PNG にする", async () => {
    const camera = { pos: [0, 0, 5], look: [0, 0, 0], fov: 45 } as const;
    const png = await encodePng(renderFrame([], camera, { width: 12, height: 8 }));
    const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
    expect(info).toMatchObject({ width: 12, height: 8, channels: 3 });
    expect(new Set(data)).toEqual(new Set([235]));
  });
});
