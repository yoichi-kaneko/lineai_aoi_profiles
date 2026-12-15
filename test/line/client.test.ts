import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HTTPFetchError } from "@line/bot-sdk";

const { pushMock } = vi.hoisted(() => ({ pushMock: vi.fn() }));

// 実際の LINE へは送らない。runPushCli が生成するクライアントの pushMessage をスタブに差し替える
vi.mock("@line/bot-sdk", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@line/bot-sdk")>();
  return {
    ...actual,
    messagingApi: {
      ...actual.messagingApi,
      MessagingApiClient: vi.fn(function () {
        return { pushMessage: pushMock };
      }),
    },
  };
});

import {
  classifyPushError,
  exitCodeFor,
  notAttemptedResults,
  pushToDestinations,
  readMessageText,
  resolveDestinationKinds,
  runPushCli,
  type DestinationResult,
} from "../../src/line/client.js";

function httpError(status: number, body = ""): HTTPFetchError {
  return new HTTPFetchError(`HTTP ${status}`, {
    status,
    statusText: "",
    headers: new Headers(),
    body,
  });
}

function networkError(code: string): Error {
  return new TypeError("fetch failed", { cause: Object.assign(new Error(code), { code }) });
}

const TARGETS = [
  { destination: "user" as const, to: "U-test" },
  { destination: "group" as const, to: "C-test" },
];

describe("line/client", () => {
  describe("resolveDestinationKinds", () => {
    it("both は user → group の順に展開する", () => {
      expect(resolveDestinationKinds("user")).toEqual(["user"]);
      expect(resolveDestinationKinds("group")).toEqual(["group"]);
      expect(resolveDestinationKinds("both")).toEqual(["user", "group"]);
    });

    it.each(["all", "constructor", "__proto__", "toString", "hasOwnProperty"])(
      "不正な値（%s）は null を返す",
      (value) => {
        expect(resolveDestinationKinds(value)).toBeNull();
      },
    );
  });

  describe("classifyPushError", () => {
    it("4xx は失敗。429 だけはやり直してよい", () => {
      expect(classifyPushError(httpError(400))).toEqual({
        status: "failed",
        httpStatus: 400,
        retryable: false,
      });
      expect(classifyPushError(httpError(429))).toEqual({
        status: "failed",
        httpStatus: 429,
        retryable: true,
      });
    });

    it("5xx は受け付けられたか分からないため結果不明", () => {
      expect(classifyPushError(httpError(500))).toEqual({ status: "unknown", httpStatus: 500 });
    });

    it("接続できなかったネットワークエラーは失敗（やり直してよい）", () => {
      expect(classifyPushError(networkError("ECONNREFUSED"))).toEqual({
        status: "failed",
        errorCode: "ECONNREFUSED",
        retryable: true,
      });
      expect(classifyPushError(networkError("ENOTFOUND")).status).toBe("failed");
    });

    it("接続後に切れたネットワークエラーや、分類できない例外は結果不明", () => {
      expect(classifyPushError(networkError("ECONNRESET"))).toEqual({
        status: "unknown",
        errorCode: "ECONNRESET",
      });
      expect(classifyPushError(new Error("unexpected"))).toEqual({ status: "unknown" });
    });
  });

  describe("pushToDestinations", () => {
    it("すべて成功すれば宛先ごとに sent を返す", async () => {
      const push = vi.fn().mockResolvedValue({});
      const results = await pushToDestinations(TARGETS, [{ type: "text", text: "本文" }], push);
      expect(results.map((r) => r.status)).toEqual(["sent", "sent"]);
      expect(push).toHaveBeenCalledTimes(2);
    });

    it("user の成功後に group が拒否されても、user は成功のまま残る", async () => {
      const push = vi.fn().mockResolvedValueOnce({}).mockRejectedValueOnce(httpError(403));
      const results = await pushToDestinations(TARGETS, [{ type: "text", text: "本文" }], push);
      expect(results).toEqual([
        { destination: "user", stage: "push", status: "sent" },
        { destination: "group", stage: "push", status: "failed", httpStatus: 403, retryable: false },
      ]);
    });

    it("先の宛先が結果不明でも、残りの宛先へは送信を試みる", async () => {
      const push = vi.fn().mockRejectedValueOnce(httpError(502)).mockResolvedValueOnce({});
      const onError = vi.fn();
      const results = await pushToDestinations(
        TARGETS,
        [{ type: "text", text: "本文" }],
        push,
        onError,
      );
      expect(results.map((r) => [r.destination, r.status])).toEqual([
        ["user", "unknown"],
        ["group", "sent"],
      ]);
      expect(onError).toHaveBeenCalledWith("user", expect.any(HTTPFetchError));
    });
  });

  describe("exitCodeFor", () => {
    const sent: DestinationResult = { destination: "user", stage: "push", status: "sent" };

    it("すべて sent のときだけ 0", () => {
      expect(exitCodeFor([sent])).toBe(0);
      expect(exitCodeFor([sent, { ...sent, destination: "group", status: "unknown" }])).toBe(1);
      expect(exitCodeFor(notAttemptedResults(["user"]))).toBe(1);
      expect(exitCodeFor([])).toBe(1);
    });
  });

  describe("runPushCli", () => {
    let logSpy: ReturnType<typeof vi.spyOn>;
    let errorSpy: ReturnType<typeof vi.spyOn>;
    let originalExitCode: typeof process.exitCode;
    let workDir: string;
    let messageFile: string;

    beforeEach(() => {
      originalExitCode = process.exitCode;
      logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
      errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      vi.stubEnv("LINE_ACCESS_TOKEN", "token-test");
      vi.stubEnv("LINE_DESTINATION_USER_ID", "U-test");
      vi.stubEnv("LINE_DESTINATION_GROUP_ID", "C-test");
      workDir = mkdtempSync(join(tmpdir(), "line-client-test-"));
      messageFile = join(workDir, "line_message.txt");
      writeFileSync(messageFile, "本文");
      pushMock.mockReset();
    });

    afterEach(() => {
      process.exitCode = originalExitCode;
      logSpy.mockRestore();
      errorSpy.mockRestore();
      vi.unstubAllEnvs();
      rmSync(workDir, { recursive: true, force: true });
    });

    function printedResults(): DestinationResult[] {
      expect(logSpy).toHaveBeenCalledTimes(1);
      return JSON.parse(String(logSpy.mock.calls[0][0])).results;
    }

    function textMessages() {
      return [{ type: "text" as const, text: readMessageText(messageFile) }];
    }

    it("成功すると宛先ごとの結果を JSON で出し、終了コードは 0", async () => {
      pushMock.mockResolvedValue({});
      await runPushCli("user", textMessages);
      expect(printedResults()).toEqual([{ destination: "user", stage: "push", status: "sent" }]);
      expect(process.exitCode).toBe(0);
    });

    it("both で group だけ失敗すると、宛先ごとに分けて返し、終了コードは 1", async () => {
      pushMock.mockResolvedValueOnce({}).mockRejectedValueOnce(httpError(429, '{"message":"rate limit"}'));
      await runPushCli("both", textMessages);
      expect(printedResults()).toEqual([
        { destination: "user", stage: "push", status: "sent" },
        { destination: "group", stage: "push", status: "failed", httpStatus: 429, retryable: true },
      ]);
      expect(process.exitCode).toBe(1);
      expect(errorSpy).toHaveBeenCalledWith("[group] failed: HTTP 429 / rate limit");
    });

    it("診断情報に送信先の ID と本文を含めない", async () => {
      pushMock.mockRejectedValue(httpError(400, '{"message":"invalid"}'));
      await runPushCli("both", textMessages);
      const printed = [...logSpy.mock.calls, ...errorSpy.mock.calls].flat().join("\n");
      expect(printed).not.toContain("U-test");
      expect(printed).not.toContain("C-test");
      expect(printed).not.toContain("本文");
    });

    it("環境変数が欠けていれば送信せず、すべての宛先を not_attempted で返す", async () => {
      vi.stubEnv("LINE_DESTINATION_GROUP_ID", "");
      await runPushCli("both", textMessages);
      expect(pushMock).not.toHaveBeenCalled();
      expect(printedResults()).toEqual([
        { destination: "user", stage: "prepare", status: "not_attempted" },
        { destination: "group", stage: "prepare", status: "not_attempted" },
      ]);
      expect(process.exitCode).toBe(1);
    });

    it("本文を組み立てられなければ送信せず not_attempted で返す", async () => {
      await runPushCli("user", () => {
        throw new Error("メッセージファイルを読み込めませんでした");
      });
      expect(pushMock).not.toHaveBeenCalled();
      expect(printedResults()).toEqual([
        { destination: "user", stage: "prepare", status: "not_attempted" },
      ]);
    });

    it.each(["everyone", "constructor", "__proto__"])(
      "不正な destination（%s）は使い方の誤りとして JSON を出さずに終える",
      async (value) => {
        await runPushCli(value, textMessages);
        expect(logSpy).not.toHaveBeenCalled();
        expect(pushMock).not.toHaveBeenCalled();
        expect(process.exitCode).toBe(1);
        expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining("不正な destination 値"));
      },
    );
  });
});
