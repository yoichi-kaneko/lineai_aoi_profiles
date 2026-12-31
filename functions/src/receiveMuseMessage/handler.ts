import { Timestamp } from "@google-cloud/firestore";
import { verifyBearerToken } from "../lib/bearerToken";
import { jstYmd, startOfJstDay } from "../lib/jstDate";
import { summarizeError } from "../lib/lineImageStore";

/**
 * 外部のパーソナル AI エージェント「Muse」が集めた情報を受け、`muse_messages` へ保存する。
 *
 * Muse の文章にはメールやウェブの内容が混ざるため、碧衣への指示や言葉としては扱わない。
 * `notes` には保存せず、EC2 も起動しない。碧衣は、次の定期報告（暁・小夜）のときに参考として読む。
 */

export const MUSE_COLLECTION = "muse_messages";

/** 1日2回の枠。`morning` は暁、`evening` は小夜が読む。 */
export const MUSE_SLOTS = ["morning", "evening"] as const;
/** 情報の分類。天気は碧衣が自分で取得するため、分類に含めない。 */
export const MUSE_CATEGORIES = ["transport", "reservation", "deadline", "other"] as const;
/** 情報の出どころ。 */
export const MUSE_SOURCES = ["calendar", "gmail", "web", "other"] as const;

/**
 * 受け付ける件数と文字数の上限。
 *
 * `text` は、手順書（`muse/instructions.md`）で200字以内と伝えている。わずかな超過で1回分の
 * 情報をすべて失わないよう、受け側の上限には余裕を持たせる。
 */
export const MUSE_LIMITS = { items: 3, text: 300, sourceName: 60 } as const;

export type MuseSlot = (typeof MUSE_SLOTS)[number];

export interface MuseItem {
  category: (typeof MUSE_CATEGORIES)[number];
  source: (typeof MUSE_SOURCES)[number];
  source_name?: string;
  text: string;
  /** Muse が確認した時刻（JST の ISO 8601） */
  checked_at: string;
  /** 元の情報が更新された時刻（JST の ISO 8601）。分かるときだけ */
  source_updated_at?: string;
}

export interface MuseMessage {
  slot: MuseSlot;
  items: MuseItem[];
  /** 接続の確認用。`true` なら検証だけを行い、保存しない。 */
  dryRun: boolean;
}

export type MuseParseResult = { ok: true; message: MuseMessage } | { ok: false; reason: string };

export interface FirestoreLike {
  collection(name: string): {
    doc(id: string): { create(data: Record<string, unknown>): Promise<unknown> };
  };
}

export interface MuseHandlerDeps {
  firestore: FirestoreLike;
  now?: () => Date;
  env?: NodeJS.ProcessEnv;
}

export interface MuseHandlerRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export interface MuseHandlerResponse {
  status(code: number): { send(body: string): void };
}

/** 入力の誤り。`message` は応答に載せるため、受け取った値そのものは含めない。 */
class InvalidMessageError extends Error {}

const ISO_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** gRPC の ALREADY_EXISTS。`create()` は、同じ ID のドキュメントがあるとこのコードで失敗する。 */
const GRPC_ALREADY_EXISTS = 6;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseEnum<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  const found = allowed.find((candidate) => candidate === value);
  if (!found) {
    throw new InvalidMessageError(`${field} must be one of: ${allowed.join(", ")}`);
  }
  return found;
}

/**
 * 制御文字と改行を空白に置き換え、続く空白を1つにまとめる。
 *
 * 1件を1段落の文に保ち、見出しや箇条書きを装った文面が、碧衣の読む記録の中で浮き上がらないようにする。
 */
function parseText(value: unknown, maxLength: number, field: string): string {
  if (typeof value !== "string") {
    throw new InvalidMessageError(`${field} must be a string`);
  }
  const text = value.replace(/[\s\p{Cc}\p{Cf}]+/gu, " ").trim();
  if (text === "") {
    throw new InvalidMessageError(`${field} must not be empty`);
  }
  if ([...text].length > maxLength) {
    throw new InvalidMessageError(`${field} must be ${maxLength} characters or fewer`);
  }
  return text;
}

/** `Date.parse` は 2月30日などを翌月へ繰り上げるため、日付の部分が暦にあるかを別に確かめる。 */
function hasExistingDate(isoTime: string): boolean {
  const date = isoTime.slice(0, 10);
  const ms = Date.parse(`${date}T00:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === date;
}

/** 時差の付いた ISO 8601 の時刻を、JST の表記（秒まで）へそろえる。 */
function parseTime(value: unknown, field: string): string {
  const ms =
    typeof value === "string" && ISO_WITH_OFFSET.test(value) && hasExistingDate(value)
      ? Date.parse(value)
      : NaN;
  if (Number.isNaN(ms)) {
    throw new InvalidMessageError(`${field} must be an existing date and time in ISO 8601 with a time zone offset`);
  }
  return `${new Date(ms + JST_OFFSET_MS).toISOString().slice(0, 19)}+09:00`;
}

function parseItem(value: unknown, field: string): MuseItem {
  if (!isRecord(value)) {
    throw new InvalidMessageError(`${field} must be an object`);
  }
  return {
    category: parseEnum(value.category, MUSE_CATEGORIES, `${field}.category`),
    source: parseEnum(value.source, MUSE_SOURCES, `${field}.source`),
    ...(value.source_name == null
      ? {}
      : { source_name: parseText(value.source_name, MUSE_LIMITS.sourceName, `${field}.source_name`) }),
    text: parseText(value.text, MUSE_LIMITS.text, `${field}.text`),
    checked_at: parseTime(value.checked_at, `${field}.checked_at`),
    ...(value.source_updated_at == null
      ? {}
      : { source_updated_at: parseTime(value.source_updated_at, `${field}.source_updated_at`) }),
  };
}

/**
 * 本文を検証し、保存する形へ整える。
 *
 * 決めた項目だけを取り出し、それ以外は捨てる。`items` は空でもよい（伝えることが無い日も、
 * タスクが動いたことを記録に残すため）。
 */
export function parseMuseMessage(body: unknown): MuseParseResult {
  try {
    if (!isRecord(body)) {
      throw new InvalidMessageError("body must be a JSON object (Content-Type: application/json)");
    }
    const slot = parseEnum(body.slot, MUSE_SLOTS, "slot");
    // "true" のような文字列を確認用と取り違えて保存しないよう、真偽値だけを受け付ける
    if (body.dry_run !== undefined && typeof body.dry_run !== "boolean") {
      throw new InvalidMessageError("dry_run must be a boolean");
    }
    if (!Array.isArray(body.items)) {
      throw new InvalidMessageError("items must be an array");
    }
    if (body.items.length > MUSE_LIMITS.items) {
      throw new InvalidMessageError(`items must have ${MUSE_LIMITS.items} elements or fewer`);
    }
    return {
      ok: true,
      message: {
        slot,
        items: body.items.map((item, index) => parseItem(item, `items[${index}]`)),
        dryRun: body.dry_run === true,
      },
    };
  } catch (error) {
    if (error instanceof InvalidMessageError) {
      return { ok: false, reason: error.message };
    }
    throw error;
  }
}

/** 日付と枠から決まる ID。同じ枠の2通目を `create()` で弾き、1日2回の上限を守る。 */
export function buildMuseDocId(receivedAt: Date, slot: MuseSlot): string {
  return `${jstYmd(receivedAt)}_${slot}`;
}

export function createReceiveMuseMessageHandler(deps: MuseHandlerDeps) {
  const now = deps.now ?? (() => new Date());

  return async (req: MuseHandlerRequest, res: MuseHandlerResponse): Promise<void> => {
    const expectedToken = ((deps.env ?? process.env).MUSE_API_TOKEN ?? "").trim();
    if (!expectedToken) {
      res.status(500).send("MUSE_API_TOKEN is not configured");
      return;
    }

    const auth = verifyBearerToken(req.headers.authorization, expectedToken);
    if (auth !== "ok") {
      // 登録したトークンが届かない原因を切り分けられるよう、種別だけを残す。値は出さない
      console.warn(`Muse message rejected: authorization ${auth}`);
      res.status(401).send("Unauthorized");
      return;
    }

    if (req.method !== "POST") {
      res.status(405).send("Method Not Allowed");
      return;
    }

    const parsed = parseMuseMessage(req.body);
    if (!parsed.ok) {
      console.warn(`Muse message rejected: ${parsed.reason}`);
      res.status(400).send(`Bad Request: ${parsed.reason}`);
      return;
    }

    // ログには枠と件数だけを出し、本文は出さない
    const { slot, items, dryRun } = parsed.message;
    if (dryRun) {
      console.log(`Muse message: slot=${slot}, items=${items.length}, dry_run`);
      res.status(200).send("OK (dry_run: not saved)");
      return;
    }

    const receivedAt = now();
    try {
      await deps.firestore
        .collection(MUSE_COLLECTION)
        .doc(buildMuseDocId(receivedAt, slot))
        .create({
          date: Timestamp.fromDate(startOfJstDay(receivedAt)),
          type: slot,
          description: JSON.stringify({ items }),
          createdAt: Timestamp.fromDate(receivedAt),
        });
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code === GRPC_ALREADY_EXISTS) {
        console.warn(`Muse message rejected: slot=${slot} is already received today`);
        res.status(409).send("Conflict: this slot is already received today");
        return;
      }
      console.error("Muse message save failed:", summarizeError(error));
      res.status(500).send("Failed to save");
      return;
    }

    console.log(`Muse message: slot=${slot}, items=${items.length}, saved`);
    res.status(200).send("OK");
  };
}
