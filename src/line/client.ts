import dotenv from "dotenv";
import { readFileSync } from "fs";
import { resolve } from "path";
import { fileURLToPath } from "url";
import { messagingApi } from "@line/bot-sdk";

// src/line/ -> src/ -> project root
const __dirname = fileURLToPath(new URL(".", import.meta.url));
dotenv.config({ path: resolve(__dirname, "../../.env"), quiet: true });

/** 送信先の種別。ID そのものは結果に含めない */
export type DestinationKind = "user" | "group";

/**
 * 宛先ごとの送信結果。
 * - sent: 送信 API が成功を返した
 * - failed: LINE が受け付けなかったことが分かる（拒否の応答、接続できなかった）
 * - unknown: 受け付けられたか分からない（サーバーエラー、応答の途中で切れた など）
 * - not_attempted: 送信の前（本文の読み込み・環境変数の確認）で止まった
 */
export type PushStatus = "sent" | "failed" | "unknown" | "not_attempted";

export interface DestinationResult {
  destination: DestinationKind;
  /** どの段階の結果か。prepare は送信前、push は送信 API の呼び出し */
  stage: "prepare" | "push";
  status: PushStatus;
  /** LINE が返した HTTP ステータス（応答があった場合のみ） */
  httpStatus?: number;
  /** ネットワークエラーのコード（ECONNRESET など。ある場合のみ） */
  errorCode?: string;
  /** failed のうち、同じ内容でやり直してよいもの（429・接続できなかった） */
  retryable?: boolean;
}

const DESTINATION_KINDS: Record<string, DestinationKind[]> = {
  user: ["user"],
  group: ["group"],
  both: ["user", "group"],
};

const DESTINATION_ENV: Record<DestinationKind, string> = {
  user: "LINE_DESTINATION_USER_ID",
  group: "LINE_DESTINATION_GROUP_ID",
};

/**
 * 接続を確立する前に失敗したことを示すコード。リクエストが LINE へ届いていないため、
 * 送られていないと判断でき、やり直しても二重送信にならない。
 */
const CONNECT_PHASE_ERROR_CODES = new Set([
  "ENOTFOUND",
  "EAI_AGAIN",
  "ECONNREFUSED",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "UND_ERR_CONNECT_TIMEOUT",
]);

export function parseArgs(argv: string[]): { destination: string; remaining: string[] } {
  const idx = argv.indexOf("--destination");
  if (idx === -1) return { destination: "user", remaining: argv };
  const destination = argv[idx + 1] ?? "user";
  const remaining = argv.filter((_, i) => i !== idx && i !== idx + 1);
  return { destination, remaining };
}

/**
 * `--destination` の値を送信先の種別の並びに変換する。不正な値なら null。
 * `constructor` などの継承プロパティを通さないよう、自身のプロパティだけを引く。
 */
export function resolveDestinationKinds(destination: string): DestinationKind[] | null {
  return Object.hasOwn(DESTINATION_KINDS, destination) ? DESTINATION_KINDS[destination] : null;
}

function requireEnvValue(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`環境変数 ${name} が設定されていません`);
  }
  return value;
}

/** メッセージ本文を保存したファイルを読み込んで返す。読めなければ例外を投げる */
export function readMessageText(filePath: string): string {
  try {
    return readFileSync(filePath, "utf-8");
  } catch (error) {
    throw new Error(
      `メッセージファイルを読み込めませんでした: ${filePath} ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

function errorCodeOf(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code = (error as { code?: unknown }).code;
  if (typeof code === "string") return code;
  const cause = (error as { cause?: unknown }).cause;
  return cause === undefined || cause === error ? undefined : errorCodeOf(cause);
}

function httpStatusOf(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const status = (error as { status?: unknown }).status;
  return typeof status === "number" ? status : undefined;
}

/**
 * pushMessage の例外を、送信の結果として分類する。
 *
 * LINE は 5xx を返したときにリクエストを処理したかを保証しないため、5xx は結果不明とする。
 * 4xx は受け付けなかったことが分かるため失敗とし、429 だけはやり直してよいものとする。
 * 応答が無い例外は、接続前に失敗したと分かるものだけを失敗とし、それ以外は結果不明とする。
 */
export function classifyPushError(
  error: unknown
): Pick<DestinationResult, "status" | "httpStatus" | "errorCode" | "retryable"> {
  const httpStatus = httpStatusOf(error);
  if (httpStatus !== undefined) {
    if (httpStatus === 429) return { status: "failed", httpStatus, retryable: true };
    if (httpStatus >= 400 && httpStatus < 500) {
      return { status: "failed", httpStatus, retryable: false };
    }
    return { status: "unknown", httpStatus };
  }

  const errorCode = errorCodeOf(error);
  if (errorCode && CONNECT_PHASE_ERROR_CODES.has(errorCode)) {
    return { status: "failed", errorCode, retryable: true };
  }
  return errorCode ? { status: "unknown", errorCode } : { status: "unknown" };
}

/**
 * 宛先ごとに pushMessage を呼び、結果を宛先ごとに返す。
 * 先の宛先が失敗しても、残りの宛先へは送信を試みる（宛先ごとに結果を分けるため）。
 */
export async function pushToDestinations(
  targets: { destination: DestinationKind; to: string }[],
  messages: messagingApi.Message[],
  push: (request: messagingApi.PushMessageRequest) => Promise<unknown>,
  onError?: (destination: DestinationKind, error: unknown) => void
): Promise<DestinationResult[]> {
  const results: DestinationResult[] = [];
  for (const { destination, to } of targets) {
    try {
      await push({ to, messages });
      results.push({ destination, stage: "push", status: "sent" });
    } catch (error) {
      onError?.(destination, error);
      results.push({ destination, stage: "push", ...classifyPushError(error) });
    }
  }
  return results;
}

/** 送信前に止まった場合の結果。どの宛先にも送っていない */
export function notAttemptedResults(kinds: DestinationKind[]): DestinationResult[] {
  return kinds.map((destination) => ({ destination, stage: "prepare", status: "not_attempted" }));
}

/** すべての宛先へ送信できたときだけ 0 を返す */
export function exitCodeFor(results: DestinationResult[]): number {
  return results.length > 0 && results.every((r) => r.status === "sent") ? 0 : 1;
}

/** LINE の 4xx/5xx 応答本文から、要約の `message` だけを取り出す（ID・本文は含まない） */
function lineErrorMessageOf(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const body = (error as { body?: unknown }).body;
  if (typeof body !== "string") return undefined;
  try {
    const parsed = JSON.parse(body) as { message?: unknown };
    return typeof parsed.message === "string" ? parsed.message.slice(0, 200) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * send_text / send_image / send_audio が共有する CLI の本体。
 *
 * 送信を試みた場合も、送信前に止まった場合も、宛先ごとの結果を1行の JSON
 * （`{"results":[...]}`）で標準出力へ書く。すべて sent のときだけ終了コード 0 で終わる。
 * 出力を書き切ってから終わるよう、process.exit ではなく process.exitCode を使う。
 * `--destination` の値が不正なときは、使い方の誤りとして JSON を出さずに終了コード 1 で終わる。
 */
export async function runPushCli(
  destination: string,
  buildMessages: () => messagingApi.Message[]
): Promise<void> {
  const kinds = resolveDestinationKinds(destination);
  if (!kinds) {
    console.error(
      `不正な destination 値: ${destination}。user / group / both のいずれかを指定してください`
    );
    process.exitCode = 1;
    return;
  }

  let client: messagingApi.MessagingApiClient;
  let targets: { destination: DestinationKind; to: string }[];
  let messages: messagingApi.Message[];
  try {
    messages = buildMessages();
    targets = kinds.map((kind) => ({ destination: kind, to: requireEnvValue(DESTINATION_ENV[kind]) }));
    client = new messagingApi.MessagingApiClient({
      channelAccessToken: requireEnvValue("LINE_ACCESS_TOKEN"),
    });
  } catch (error) {
    console.error(
      "送信の前に止まりました（どの宛先にも送っていません）:",
      error instanceof Error ? error.message : String(error)
    );
    const results = notAttemptedResults(kinds);
    console.log(JSON.stringify({ results }));
    process.exitCode = exitCodeFor(results);
    return;
  }

  const errors = new Map<DestinationKind, unknown>();
  const results = await pushToDestinations(
    targets,
    messages,
    (request) => client.pushMessage(request),
    (kind, error) => errors.set(kind, error)
  );

  for (const result of results) {
    if (result.status === "sent") continue;
    const detail = [
      result.httpStatus !== undefined ? `HTTP ${result.httpStatus}` : undefined,
      result.errorCode,
      lineErrorMessageOf(errors.get(result.destination)),
    ]
      .filter(Boolean)
      .join(" / ");
    console.error(`[${result.destination}] ${result.status}${detail ? `: ${detail}` : ""}`);
  }
  console.log(JSON.stringify({ results }));
  process.exitCode = exitCodeFor(results);
}
