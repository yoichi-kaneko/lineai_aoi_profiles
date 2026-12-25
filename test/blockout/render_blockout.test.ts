import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "fs";
import os from "os";
import path from "path";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BLOCKOUT_ASSETS_DIR,
  encodePng,
  loadLibraryFor,
  loadScene,
  parseArgs,
  resolveOutputPath,
} from "../../src/blockout/render_blockout";
import { renderFrame } from "../../src/blockout/renderer";
import { parseScene } from "../../src/blockout/schema";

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

describe("ファイルの読み書き", () => {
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

  it("場面の誤りを、入力したファイル名と項目で示す", () => {
    const scenePath = path.join(workDir, "draft.json");
    writeFileSync(scenePath, '{"room":"r","camera":{"pos":[0,1,2],"look":[0,1,0],"fov":0}}');
    expect(() => loadScene(scenePath)).toThrow(/^draft\.json\.camera\.fov: /);
    writeFileSync(scenePath, "{");
    expect(() => loadScene(scenePath)).toThrow(/JSON を読み込めません: .*draft\.json/);
  });

  it("部屋を直接書いた場面は、使わない部屋のデータに誤りがあっても読み込める", () => {
    cpSync(BLOCKOUT_ASSETS_DIR, workDir, { recursive: true });
    writeFileSync(path.join(workDir, "rooms", "broken.json"), "{");
    const camera = { pos: [0, 1.5, -1], look: [0, 1, -3], fov: 45 };
    const shell = {
      size: [4, 2.6, 4],
      walls: ["back"],
      wallColor: "#d8cbb8",
      floorColors: ["#a58a6c", "#9a7f62"],
      ceilingColor: null,
    };
    const inline = parseScene({ room: { label: "喫茶店", shell, items: [] }, camera });
    const { rooms, characters } = loadLibraryFor(inline, workDir);
    expect(rooms).toEqual({});
    expect(Object.keys(characters)).toContain("aoi");

    const named = parseScene({ room: "aoi_room", camera });
    expect(() => loadLibraryFor(named, workDir)).toThrow(/JSON を読み込めません: .*broken\.json/);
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

  it.skipIf(process.platform === "win32")("リンク先がまだ無いリンクへの出力を拒否する", () => {
    mkdirSync(path.join(root, "tmp"));
    symlinkSync(path.join("..", "assets", "new.png"), path.join(root, "tmp", "new.png"));
    expect(() => resolveOutputPath("tmp/new.png", root)).toThrow(/リンク先の無い/);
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
