import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  appendGuide,
  appendStderrTail,
  buildChildEnv,
  buildCodexArgs,
  buildScratchImageName,
  formatStderrForReport,
  hasTimeForImageReview,
  parseArgs,
  readGuide,
  resolveConfig,
  resolveImageFile,
} from "../../src/codex/review.js";

describe("codex/review", () => {
  describe("parseArgs", () => {
    it("依頼文のパスを受け取り、出力先は既定値を使う", () => {
      expect(parseArgs(["tmp/codex_review_input.md"])).toEqual({
        inputPath: "tmp/codex_review_input.md",
        outputPath: "tmp/codex_review_result.md",
      });
    });

    it("--out で出力先を指定できる", () => {
      expect(
        parseArgs(["tmp/in.md", "--out", "tmp/out.md"]),
      ).toEqual({ inputPath: "tmp/in.md", outputPath: "tmp/out.md" });
    });

    it("依頼文のパスが無ければ拒否する", () => {
      expect(() => parseArgs([])).toThrow("レビュー依頼文のファイルパス");
      expect(() => parseArgs(["--out", "tmp/out.md"])).toThrow(
        "レビュー依頼文のファイルパス",
      );
    });

    it("--out の値が欠けていれば拒否する", () => {
      expect(() => parseArgs(["tmp/in.md", "--out"])).toThrow("--out には");
      expect(() => parseArgs(["tmp/in.md", "--out", "--foo"])).toThrow("--out には");
    });

    it("不明なオプション・余分な引数を拒否する", () => {
      expect(() => parseArgs(["tmp/in.md", "--bogus"])).toThrow("不明なオプション");
      expect(() => parseArgs(["tmp/in.md", "tmp/other.md"])).toThrow("引数が多すぎます");
    });

    it("--image で添付する画像を指定できる", () => {
      expect(
        parseArgs(["tmp/in.md", "--image", "tmp/a.png", "--out", "tmp/out.md"]),
      ).toEqual({
        inputPath: "tmp/in.md",
        outputPath: "tmp/out.md",
        imagePath: "tmp/a.png",
      });
    });

    it("--image の値の欠落・複数指定を拒否する", () => {
      expect(() => parseArgs(["tmp/in.md", "--image"])).toThrow("--image には");
      expect(() => parseArgs(["tmp/in.md", "--image", "--out", "tmp/o.md"])).toThrow(
        "--image には",
      );
      expect(() =>
        parseArgs(["tmp/in.md", "--image", "tmp/a.png", "--image", "tmp/b.png"]),
      ).toThrow("1枚だけ");
    });

    it("--image に --out が無ければ、レビュー結果を消さないよう拒否する", () => {
      expect(() => parseArgs(["tmp/in.md", "--image", "tmp/a.png"])).toThrow(
        "--out で別の出力先",
      );
    });
  });

  describe("--guide", () => {
    it("添える手順の名前を受け取る", () => {
      expect(parseArgs(["tmp/in.md", "--guide", "yomiyasu"])).toEqual({
        inputPath: "tmp/in.md",
        outputPath: "tmp/codex_review_result.md",
        guide: "yomiyasu",
      });
    });

    it("値が無い場合と、用意していない名前を拒否する", () => {
      expect(() => parseArgs(["tmp/in.md", "--guide"])).toThrow("--guide");
      expect(() => parseArgs(["tmp/in.md", "--guide", "--out", "tmp/out.md"])).toThrow(
        "--guide",
      );
      // オブジェクトが元から持つ名前を、用意した手順と取り違えない
      for (const name of ["natural-japanese", "constructor", "toString"]) {
        expect(() => parseArgs(["tmp/in.md", "--guide", name])).toThrow("yomiyasu");
      }
    });
  });

  describe("readGuide", () => {
    let rootDir: string;

    beforeEach(() => {
      rootDir = mkdtempSync(join(tmpdir(), "guide-"));
    });

    afterEach(() => {
      rmSync(rootDir, { recursive: true, force: true });
    });

    it("リポジトリに置いた yomiyasu の手順と、エッセイ向けの参照ファイルを読む", () => {
      const documents = readGuide("yomiyasu");
      expect(documents.map((document) => document.name)).toEqual([
        "SKILL.md",
        "references/doc-types/essay.md",
        "references/domains/essay.md",
      ]);
      // 依頼文（.claude/docs/codex_review.md のセクション6）が名指しする見出し
      expect(documents[0].text).toContain("## 1. 基本原則");
      expect(documents[0].text).toContain("### Step 2: 上から読み、1か所ずつ直す");
      expect(documents[0].text).toContain("## 3. 出力フォーマット");
    });

    it("1つでも読めなければ例外を投げる（一部だけを添えない）", () => {
      const skillDir = join(rootDir, ".agents/skills/yomiyasu");
      mkdirSync(skillDir, { recursive: true });
      writeFileSync(join(skillDir, "SKILL.md"), "手順");
      expect(() => readGuide("yomiyasu", rootDir)).toThrow();
    });
  });

  describe("appendGuide", () => {
    it("依頼文の後ろに、レビューの対象ではないと断って手順を添える", () => {
      const text = appendGuide("# レビュー依頼\n\n本文\n", "yomiyasu", [
        { name: "SKILL.md", text: "手順の本文\n" },
        { name: "references/a.md", text: "参照の本文" },
      ]);
      expect(text.startsWith("# レビュー依頼\n\n本文\n")).toBe(true);
      expect(text).toContain("# 付録: yomiyasu の推敲手順");
      expect(text).toContain("レビューの対象ではありません");
      expect(text.indexOf("手順の本文")).toBeLessThan(text.indexOf("参照の本文"));
      expect(text).toContain("<<<付録 1/2 ここから: SKILL.md>>>\n手順の本文\n<<<付録 1/2 ここまで>>>");
      expect(text).toContain("<<<付録 2/2 ここから: references/a.md>>>\n参照の本文\n<<<付録 2/2 ここまで>>>");
    });
  });

  describe("resolveConfig", () => {
    it("未設定なら有効・既定タイムアウト・モデルと強度は未指定", () => {
      expect(resolveConfig({})).toEqual({
        enabled: true,
        timeoutMs: 240_000,
        model: undefined,
        effort: undefined,
      });
    });

    it("CODEX_REVIEW_ENABLED の否定値でのみ無効になる", () => {
      for (const value of ["false", "FALSE", "0", "no", "off"]) {
        expect(resolveConfig({ CODEX_REVIEW_ENABLED: value }).enabled).toBe(false);
      }
      for (const value of ["true", "1", "yes", ""]) {
        expect(resolveConfig({ CODEX_REVIEW_ENABLED: value }).enabled).toBe(true);
      }
    });

    it("タイムアウトを秒で受け取りミリ秒へ直す", () => {
      expect(resolveConfig({ CODEX_REVIEW_TIMEOUT_SEC: "90" }).timeoutMs).toBe(90_000);
    });

    it("壊れたタイムアウト指定は既定値へ落として警告する", () => {
      const warnings: string[] = [];
      const config = resolveConfig(
        { CODEX_REVIEW_TIMEOUT_SEC: "0" },
        (message) => warnings.push(message),
      );
      expect(config.timeoutMs).toBe(240_000);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain("CODEX_REVIEW_TIMEOUT_SEC");
    });

    it("setTimeout 上限を超えるタイムアウトは既定値へ落として警告する", () => {
      const warnings: string[] = [];
      const config = resolveConfig(
        { CODEX_REVIEW_TIMEOUT_SEC: "2147484" },
        (message) => warnings.push(message),
      );
      expect(config.timeoutMs).toBe(240_000);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain("2147483");
    });

    it("setTimeout 上限ちょうどのタイムアウトは受け入れる", () => {
      expect(resolveConfig({ CODEX_REVIEW_TIMEOUT_SEC: "2147483" }).timeoutMs).toBe(
        2_147_483_000,
      );
    });

    it("画像の評価は、専用の既定タイムアウトと環境変数を使う", () => {
      expect(resolveConfig({}, undefined, "image").timeoutMs).toBe(180_000);
      const env = {
        CODEX_REVIEW_TIMEOUT_SEC: "300",
        CODEX_IMAGE_REVIEW_TIMEOUT_SEC: "60",
      };
      expect(resolveConfig(env, undefined, "image").timeoutMs).toBe(60_000);
      expect(resolveConfig(env).timeoutMs).toBe(300_000);
    });

    it("画像の評価の壊れたタイムアウト指定は、専用の既定値へ落として警告する", () => {
      const warnings: string[] = [];
      const config = resolveConfig(
        { CODEX_IMAGE_REVIEW_TIMEOUT_SEC: "abc" },
        (message) => warnings.push(message),
        "image",
      );
      expect(config.timeoutMs).toBe(180_000);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain("CODEX_IMAGE_REVIEW_TIMEOUT_SEC");
    });

    it("画像の評価だけを止められ、レビュー全体を止めると評価も止まる", () => {
      const imageOff = { CODEX_IMAGE_REVIEW_ENABLED: "false" };
      expect(resolveConfig(imageOff, undefined, "image").enabled).toBe(false);
      expect(resolveConfig(imageOff).enabled).toBe(true);
      expect(
        resolveConfig({ CODEX_REVIEW_ENABLED: "false" }, undefined, "image").enabled,
      ).toBe(false);
    });

    it("推論強度は許可された値のみ採用し、それ以外は未指定へ落とす", () => {
      expect(resolveConfig({ CODEX_REVIEW_EFFORT: "LOW" }).effort).toBe("low");

      const warnings: string[] = [];
      const config = resolveConfig(
        { CODEX_REVIEW_EFFORT: "ultra" },
        (message) => warnings.push(message),
      );
      expect(config.effort).toBeUndefined();
      expect(warnings[0]).toContain("CODEX_REVIEW_EFFORT");
    });

    it("モデル名は前後の空白を落として受け取る", () => {
      expect(resolveConfig({ CODEX_REVIEW_MODEL: "  gpt-6-astra " }).model).toBe(
        "gpt-6-astra",
      );
      expect(resolveConfig({ CODEX_REVIEW_MODEL: "   " }).model).toBeUndefined();
    });
  });

  describe("buildCodexArgs", () => {
    it("読み取り専用・stdin 入力の codex exec を組み立てる", () => {
      expect(buildCodexArgs({})).toEqual([
        "exec",
        "--sandbox",
        "read-only",
        "--skip-git-repo-check",
        "--ephemeral",
        "--color",
        "never",
        "-o",
        "codex_review_output.md",
        "-",
      ]);
    });

    it("モデルと推論強度を指定した場合のみ引数へ足す", () => {
      const args = buildCodexArgs({ model: "gpt-6-astra", effort: "low" });
      expect(args).toContain("--model");
      expect(args[args.indexOf("--model") + 1]).toBe("gpt-6-astra");
      expect(args[args.indexOf("-c") + 1]).toBe("model_reasoning_effort='low'");
      // stdin 入力の指定は必ず末尾に置く
      expect(args[args.length - 1]).toBe("-");
    });

    it("画像は、後ろに別のオプションが続く位置へ添付する", () => {
      const args = buildCodexArgs({}, "codex_review_image.png");
      const index = args.indexOf("--image");
      expect(args[index + 1]).toBe("codex_review_image.png");
      // --image は値を複数受け取るため、直後が値だと画像として読まれる
      expect(args[index + 2].startsWith("--")).toBe(true);
      expect(args[args.length - 1]).toBe("-");
    });

    it("引数に空白を含めない（Windows の shell 経由でも壊れないこと）", () => {
      const args = buildCodexArgs({ model: "gpt-6-astra", effort: "xhigh" });
      for (const arg of args) {
        expect(arg).not.toContain(" ");
      }
    });
  });

  describe("buildScratchImageName", () => {
    it("元のパスを含まない固定名に、拡張子だけを引き継ぐ", () => {
      expect(buildScratchImageName("tmp/gpt_image_1_1.PNG")).toBe(
        "codex_review_image.png",
      );
      expect(buildScratchImageName("tmp/a b.webp")).toBe("codex_review_image.webp");
    });

    it("画像以外の拡張子を拒否する", () => {
      for (const file of ["tmp/line_message.txt", "tmp/noext", "tmp/.env"]) {
        expect(() => buildScratchImageName(file)).toThrow("添付できる画像は");
      }
    });
  });

  describe("resolveImageFile", () => {
    let baseDir: string;
    let tmpDir: string;

    beforeEach(() => {
      baseDir = mkdtempSync(join(tmpdir(), "aoi-codex-image-"));
      tmpDir = join(baseDir, "tmp");
      mkdirSync(tmpDir);
      writeFileSync(join(tmpDir, "a.png"), "image");
    });

    afterEach(() => {
      rmSync(baseDir, { recursive: true, force: true });
    });

    it("tmp/ 配下の画像を受け取る", () => {
      expect(resolveImageFile("tmp/a.png", tmpDir, baseDir)).toBe(
        realpathSync(join(tmpDir, "a.png")),
      );
    });

    it("存在しない画像・空の画像・ディレクトリを拒否する", () => {
      writeFileSync(join(tmpDir, "empty.png"), "");
      mkdirSync(join(tmpDir, "dir.png"));
      expect(() => resolveImageFile("tmp/none.png", tmpDir, baseDir)).toThrow(
        "見つかりません",
      );
      for (const file of ["tmp/empty.png", "tmp/dir.png"]) {
        expect(() => resolveImageFile(file, tmpDir, baseDir)).toThrow("空か");
      }
    });

    it("tmp/ の外の画像を拒否する", () => {
      writeFileSync(join(baseDir, "outside.png"), "image");
      for (const file of ["outside.png", "tmp/../outside.png"]) {
        expect(() => resolveImageFile(file, tmpDir, baseDir)).toThrow("tmp/ 配下");
      }
    });

    it.skipIf(process.platform === "win32")(
      "シンボリックリンクで tmp/ の外を指す画像を拒否する",
      () => {
        writeFileSync(join(baseDir, "outside.png"), "image");
        symlinkSync(join(baseDir, "outside.png"), join(tmpDir, "link.png"));
        expect(() => resolveImageFile("tmp/link.png", tmpDir, baseDir)).toThrow(
          "tmp/ 配下",
        );
      },
    );
  });

  describe("hasTimeForImageReview", () => {
    const nowMs = 1_800_000_000_000;
    const deadlineIn = (sec: number) => ({
      AOI_RUN_DEADLINE_EPOCH_SEC: String(nowMs / 1000 + sec),
    });

    it("評価の打ち切り時間と記録の時間（120秒）が残っていれば評価する", () => {
      expect(hasTimeForImageReview(deadlineIn(300), 180_000, nowMs)).toBe(true);
      expect(hasTimeForImageReview(deadlineIn(299), 180_000, nowMs)).toBe(false);
      expect(hasTimeForImageReview(deadlineIn(-10), 180_000, nowMs)).toBe(false);
    });

    it("打ち切り時刻が無い・読めないときは評価する", () => {
      expect(hasTimeForImageReview({}, 180_000, nowMs)).toBe(true);
      for (const value of ["", "abc", "0", "-1"]) {
        expect(
          hasTimeForImageReview(
            { AOI_RUN_DEADLINE_EPOCH_SEC: value },
            180_000,
            nowMs,
          ),
        ).toBe(true);
      }
    });
  });

  describe("buildChildEnv", () => {
    it("実行に必要な変数だけを渡す", () => {
      const childEnv = buildChildEnv({
        PATH: "/usr/bin",
        HOME: "/home/ec2-user",
        CODEX_HOME: "/home/ec2-user/.codex",
        HTTPS_PROXY: "http://proxy:8080",
      });
      expect(childEnv).toEqual({
        PATH: "/usr/bin",
        HOME: "/home/ec2-user",
        CODEX_HOME: "/home/ec2-user/.codex",
        HTTPS_PROXY: "http://proxy:8080",
      });
    });

    it("dotenv が展開した碧衣の認証情報を渡さない", () => {
      const childEnv = buildChildEnv({
        PATH: "/usr/bin",
        LINE_CHANNEL_ACCESS_TOKEN: "line_secret",
        TODOIST_API_TOKEN: "todoist_secret",
        TWITTER_API_SECRET: "twitter_secret",
        OPENAI_GPT_API_KEY: "gpt_image_secret",
        CLOUDINARY_API_SECRET: "cloudinary_secret",
      });
      expect(Object.keys(childEnv)).toEqual(["PATH"]);
    });

    it("未設定の変数はキーごと落とす", () => {
      expect(buildChildEnv({ PATH: undefined, HOME: "/root" })).toEqual({
        HOME: "/root",
      });
    });
  });

  describe("appendStderrTail", () => {
    const empty = { text: "", truncated: false };

    it("上限以内なら出力をそのまま連ねる", () => {
      const first = appendStderrTail(empty, "abc", 10);
      expect(appendStderrTail(first, "def", 10)).toEqual({
        text: "abcdef",
        truncated: false,
      });
    });

    it("上限を超えたら先頭を捨てて末尾を残す", () => {
      const first = appendStderrTail(empty, "abcdef", 8);
      expect(appendStderrTail(first, "ghij", 8)).toEqual({
        text: "cdefghij",
        truncated: true,
      });
    });

    it("依頼文の写しで上限に達しても、あとから届いた失敗の原因を残す", () => {
      const echoed = appendStderrTail(empty, `user\n${"依頼文".repeat(1000)}\n`, 100);
      const failed = appendStderrTail(echoed, "ERROR: model is not supported", 100);
      expect(failed.truncated).toBe(true);
      expect(failed.text).toHaveLength(100);
      expect(failed.text.endsWith("ERROR: model is not supported")).toBe(true);
    });

    it("切る位置がサロゲートペアの途中なら、壊れた文字を残さず1コード単位後ろから切る", () => {
      const result = appendStderrTail(empty, `😀${"A".repeat(9)}`, 10);
      // 下位サロゲートだけが先頭に残らないこと
      expect(result).toEqual({ text: "A".repeat(9), truncated: true });
    });

    it("切る位置がサロゲートペアの先頭なら、絵文字ごと残す", () => {
      const result = appendStderrTail(empty, `x😀${"A".repeat(8)}`, 10);
      expect(result).toEqual({ text: `😀${"A".repeat(8)}`, truncated: true });
    });

    it("一度切り捨てたら、その後の出力が短くても切り捨ての印を保つ", () => {
      const truncated = appendStderrTail(empty, "abcdefghij", 5);
      expect(appendStderrTail(truncated, "", 5)).toEqual({
        text: "fghij",
        truncated: true,
      });
    });
  });

  describe("formatStderrForReport", () => {
    it("切り捨てていなければ前後の空白を除いて返す", () => {
      expect(formatStderrForReport({ text: "\nerror\n", truncated: false })).toBe(
        "error",
      );
    });

    it("切り捨てていれば冒頭に省略の印を添える", () => {
      expect(formatStderrForReport({ text: "tail error\n", truncated: true })).toBe(
        "…（先頭を省略）\ntail error",
      );
    });

    it("空白だけなら空文字を返す", () => {
      expect(formatStderrForReport({ text: " \n", truncated: true })).toBe("");
    });
  });
});
