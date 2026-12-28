import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import os from "os";
import path from "path";

const api = vi.hoisted(() => ({ create: vi.fn(), get: vi.fn() }));
vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    interactions = { create: api.create };
    files = { get: api.get };
  },
}));

import {
  describeApiError,
  fileNameFromUri,
  generateVideo,
  hasTimeForVideo,
  imageMimeType,
  parseArgs,
} from "../../src/gemini/generate_video";

const VIDEO_URI = "https://example.com/v1beta/files/abc-123:download?alt=media";

describe("parseArgs", () => {
  it("画像1枚と、先頭・末尾の2枚を受け付ける", () => {
    expect(parseArgs(["p.txt", "a.png"])).toEqual({ promptPath: "p.txt", imagePaths: ["a.png"] });
    expect(parseArgs(["p.txt", "a.png", "b.png"]).imagePaths).toEqual(["a.png", "b.png"]);
  });

  it.each([[[]], [["p.txt"]], [["p.txt", "a.png", "b.png", "c.png"]]])(
    "過不足のある引数を拒否する: %j",
    (args) => {
      expect(() => parseArgs(args)).toThrow(/画像を1枚または2枚/);
    },
  );
});

describe("imageMimeType", () => {
  it("拡張子から判定し、大文字も受け付ける", () => {
    expect(imageMimeType("a.png")).toBe("image/png");
    expect(imageMimeType("a.JPG")).toBe("image/jpeg");
  });

  it("対応していない形式を拒否する", () => {
    expect(() => imageMimeType("a.gif")).toThrow(/対応していない画像形式/);
  });
});

describe("fileNameFromUri", () => {
  it("参照先の URI から Files API の名前を取り出す", () => {
    expect(fileNameFromUri(VIDEO_URI)).toBe("files/abc-123");
  });

  it("名前を含まない URI を拒否する", () => {
    expect(() => fileNameFromUri("https://example.com/video.mp4")).toThrow(/参照先/);
  });
});

describe("describeApiError", () => {
  const withBody = (body: unknown) => Object.assign(new Error("API error occurred"), { body });

  it("応答の本文から、コード・状態・理由を取り出す", () => {
    const error = { code: 429, status: "too_many_requests", message: "spending cap" };
    const expected = "429 too_many_requests: spending cap";
    expect(describeApiError(withBody(JSON.stringify({ error })))).toBe(expected);
    expect(describeApiError(withBody(JSON.stringify([{ error }])))).toBe(expected);
  });

  it.each([undefined, "<html>", "null", "[]", '{"error":{}}'])(
    "本文を読めない場合は、元のメッセージを返す: %s",
    (body) => {
      expect(describeApiError(withBody(body))).toBe("API error occurred");
    },
  );

  it("Error でない値も文字列にする", () => {
    expect(describeApiError("失敗")).toBe("失敗");
    expect(describeApiError(null)).toBe("null");
  });
});

describe("hasTimeForVideo", () => {
  const nowMs = 1_800_000_000_000;
  const deadlineIn = (sec: number) => ({
    AOI_RUN_DEADLINE_EPOCH_SEC: String(nowMs / 1000 + sec),
  });

  it("生成の打ち切り（480秒）と、届け終えるまで（420秒）が残っていれば生成する", () => {
    expect(hasTimeForVideo(deadlineIn(900), nowMs)).toBe(true);
    expect(hasTimeForVideo(deadlineIn(899), nowMs)).toBe(false);
  });

  it("打ち切り時刻が無い（対話起動）ときは生成する", () => {
    expect(hasTimeForVideo({}, nowMs)).toBe(true);
  });
});

/** 中断されるまで応答しない */
const stalled = (signal: AbortSignal) =>
  new Promise<never>((_, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason));
  });

describe("generateVideo", () => {
  const download = vi.fn<typeof fetch>();
  let dir: string;
  let options: { prompt: string; imagePaths: string[]; outputPath: string };

  beforeEach(() => {
    vi.stubEnv("GOOGLE_GEMINI_API_KEY", "test-key");
    vi.stubEnv("GOOGLE_GEMINI_GENERATE_VIDEO_MODEL", "");
    dir = mkdtempSync(path.join(os.tmpdir(), "generate_video-"));
    const start = path.join(dir, "start.png");
    const end = path.join(dir, "end.jpg");
    writeFileSync(start, "start");
    writeFileSync(end, "end");
    options = {
      prompt: "prompt",
      imagePaths: [start, end],
      outputPath: path.join(dir, "out", "video.mp4"),
    };
    api.create.mockResolvedValue({ status: "completed", output_video: { uri: VIDEO_URI } });
    api.get.mockResolvedValue({ state: "ACTIVE" });
    download.mockImplementation(async () => new Response("video"));
    vi.stubGlobal("fetch", download);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.resetAllMocks();
    rmSync(dir, { recursive: true, force: true });
  });

  it("先頭・末尾の順に画像を渡し、10秒・16:9 の動画を保存する", async () => {
    const result = await generateVideo(options);

    const [request, requestOptions] = api.create.mock.calls[0];
    expect(request.model).toBe("gemini-omni-1.2-flash");
    expect(request.input).toEqual([
      { type: "image", data: Buffer.from("start").toString("base64"), mime_type: "image/png" },
      { type: "image", data: Buffer.from("end").toString("base64"), mime_type: "image/jpeg" },
      { type: "text", text: "prompt" },
    ]);
    expect(request.response_format).toMatchObject({ aspect_ratio: "16:9", duration: "10s" });
    // 自動の再試行は二重の課金になりうる
    expect(requestOptions.maxRetries).toBe(0);
    const [url, init] = download.mock.calls[0];
    expect(url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/files/abc-123:download?alt=media",
    );
    expect(init?.headers).toEqual({ "x-goog-api-key": "test-key" });
    expect(result).toMatchObject({ savedPath: options.outputPath, bytes: 5 });
    expect(readFileSync(options.outputPath, "utf-8")).toBe("video");
  });

  it("環境変数で動画生成モデルを差し替えられる", async () => {
    vi.stubEnv("GOOGLE_GEMINI_GENERATE_VIDEO_MODEL", "other-model");
    expect((await generateVideo(options)).model).toBe("other-model");
  });

  it("動画が返らなければ失敗にする", async () => {
    api.create.mockResolvedValue({ status: "failed" });
    await expect(generateVideo(options)).rejects.toThrow(/動画が返りませんでした（status: failed）/);
    expect(existsSync(options.outputPath)).toBe(false);
  });

  it("動画の処理に失敗したら、取得せずに失敗にする", async () => {
    api.get.mockResolvedValue({ state: "FAILED" });
    await expect(generateVideo(options)).rejects.toThrow(/動画の処理に失敗/);
    expect(download).not.toHaveBeenCalled();
  });

  it("準備が時間内に終わらなければ打ち切る", async () => {
    api.get.mockResolvedValue({ state: "PROCESSING" });
    await expect(generateVideo({ ...options, timeoutMs: 1_000 })).rejects.toThrow(/時間内/);
    expect(download).not.toHaveBeenCalled();
  });

  it("取得の応答が止まっても、時間内に打ち切る", async () => {
    api.get.mockImplementation(({ config }: { config: { abortSignal: AbortSignal } }) =>
      stalled(config.abortSignal),
    );
    await expect(generateVideo({ ...options, timeoutMs: 100 })).rejects.toThrow(/時間内/);
    expect(download).not.toHaveBeenCalled();
  });

  it("ダウンロードの応答が止まっても、時間内に打ち切る", async () => {
    download.mockImplementation((_url, init) => stalled(init!.signal!));
    await expect(generateVideo({ ...options, timeoutMs: 100 })).rejects.toThrow(/時間内/);
    expect(existsSync(options.outputPath)).toBe(false);
  });

  it("生成のあとに失敗したら、理由とともに動画の名前を残す", async () => {
    download.mockResolvedValueOnce(new Response("", { status: 503 }));
    await expect(generateVideo(options)).rejects.toThrow(/files\/abc-123.*HTTP 503/);

    const broken = new ReadableStream({ pull: (controller) => controller.error(new Error("切断")) });
    download.mockResolvedValueOnce(new Response(broken));
    await expect(generateVideo(options)).rejects.toThrow(/files\/abc-123.*切断/);

    api.get.mockRejectedValueOnce(new Error("ECONNRESET"));
    await expect(generateVideo(options)).rejects.toThrow(/files\/abc-123.*ECONNRESET/);
    expect(existsSync(options.outputPath)).toBe(false);
  });

  it("キー・プロンプト・画像が揃わなければ、要求を送らない", async () => {
    await expect(generateVideo({ ...options, prompt: " \n" })).rejects.toThrow(/プロンプトが空/);
    await expect(generateVideo({ ...options, imagePaths: [] })).rejects.toThrow(/画像は1枚/);
    vi.stubEnv("GOOGLE_GEMINI_API_KEY", "");
    await expect(generateVideo(options)).rejects.toThrow(/GOOGLE_GEMINI_API_KEY/);
    expect(api.create).not.toHaveBeenCalled();
  });
});
