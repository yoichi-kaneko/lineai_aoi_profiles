import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Timestamp } from "@google-cloud/firestore";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildMuseDocId,
  createReceiveMuseMessageHandler,
  MUSE_CATEGORIES,
  MUSE_LIMITS,
  MUSE_SOURCES,
  parseMuseMessage,
  type FirestoreLike,
  type MuseHandlerRequest,
} from "../../src/receiveMuseMessage/handler";

const TOKEN = "test-token";
// JST 2026-12-31 03:56:40（4:00 の枠が早く始まった場合）
const RECEIVED_AT = new Date("2026-12-30T18:56:40.000Z");

const ITEM = {
  category: "transport",
  source: "web",
  source_name: "鉄道会社の公式サイト",
  text: "架空線は始発から平常どおり運転しています。",
  checked_at: "2026-12-31T03:55:00+09:00",
};

function createFirestoreMock(error?: unknown) {
  const creates: Array<{ collection: string; id: string; data: Record<string, unknown> }> = [];
  const ids = new Set<string>();
  const firestore: FirestoreLike = {
    collection: (collection) => ({
      doc: (id) => ({
        async create(data) {
          if (error) throw error;
          if (ids.has(id)) throw Object.assign(new Error("6 ALREADY_EXISTS"), { code: 6 });
          ids.add(id);
          creates.push({ collection, id, data });
        },
      }),
    }),
  };
  return { firestore, creates };
}

async function send(
  body: unknown,
  options: {
    firestore?: FirestoreLike;
    env?: NodeJS.ProcessEnv;
    request?: Partial<MuseHandlerRequest>;
    now?: Date;
  } = {},
) {
  const sent: Array<{ code: number; body: string }> = [];
  const handler = createReceiveMuseMessageHandler({
    firestore: options.firestore ?? createFirestoreMock().firestore,
    env: options.env ?? { MUSE_API_TOKEN: TOKEN },
    now: () => options.now ?? RECEIVED_AT,
  });
  await handler(
    { method: "POST", headers: { authorization: `Bearer ${TOKEN}` }, body, ...options.request },
    { status: (code) => ({ send: (text) => void sent.push({ code, body: text }) }) },
  );
  expect(sent).toHaveLength(1);
  return sent[0];
}

describe("receiveMuseMessage/handler", () => {
  let logs: string[];

  beforeEach(() => {
    logs = [];
    for (const method of ["log", "warn", "error"] as const) {
      vi.spyOn(console, method).mockImplementation((...args) => void logs.push(args.join(" ")));
    }
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("認証", () => {
    it("トークンが未設定なら 500 を返し、保存しない", async () => {
      const { firestore, creates } = createFirestoreMock();
      for (const env of [{}, { MUSE_API_TOKEN: " \n" }]) {
        expect((await send({ slot: "morning", items: [] }, { firestore, env })).code).toBe(500);
      }
      expect(creates).toHaveLength(0);
    });

    it("ヘッダーが無い・値が違うときは 401 を返し、ログにだけ種別を残す", async () => {
      const { firestore, creates } = createFirestoreMock();
      const body = { slot: "morning", items: [ITEM] };
      const missing = await send(body, { firestore, request: { headers: {} } });
      const mismatch = await send(body, {
        firestore,
        request: { headers: { authorization: "Bearer wrong-value" } },
      });
      expect(missing).toEqual({ code: 401, body: "Unauthorized" });
      expect(mismatch).toEqual(missing);
      expect(creates).toHaveLength(0);
      expect(logs[0]).toContain("missing");
      expect(logs[1]).toContain("mismatch");
      expect(logs.join("\n")).not.toContain("wrong-value");
    });

    it("認証できないときは、本文の誤りを応答に出さない", async () => {
      const result = await send("壊れた本文", { request: { headers: {} } });
      expect(result).toEqual({ code: 401, body: "Unauthorized" });
    });

    it("登録した値の末尾に改行が付いていても照合できる", async () => {
      const result = await send(
        { slot: "morning", items: [] },
        { env: { MUSE_API_TOKEN: `${TOKEN}\n` } },
      );
      expect(result.code).toBe(200);
    });

    it("POST 以外は 405 を返す", async () => {
      expect((await send(undefined, { request: { method: "GET" } })).code).toBe(405);
    });
  });

  describe("保存", () => {
    it("日付と枠から決めた ID で muse_messages に保存する", async () => {
      const { firestore, creates } = createFirestoreMock();
      const result = await send({ slot: "morning", items: [ITEM] }, { firestore });

      expect(result).toEqual({ code: 200, body: "OK" });
      expect(creates).toHaveLength(1);
      expect(creates[0].collection).toBe("muse_messages");
      expect(creates[0].id).toBe("2026-12-31_morning");
      expect(creates[0].data).toEqual({
        date: Timestamp.fromDate(new Date("2026-12-31T00:00:00.000Z")),
        type: "morning",
        description: JSON.stringify({ items: [ITEM] }),
        createdAt: Timestamp.fromDate(RECEIVED_AT),
      });
    });

    it("枠は受信時刻ではなく、送られた名前で決める", async () => {
      const { firestore, creates } = createFirestoreMock();
      await send({ slot: "evening", items: [] }, { firestore });
      expect(creates[0].id).toBe("2026-12-31_evening");
      expect(creates[0].data.type).toBe("evening");
    });

    it("同じ日の同じ枠の2通目は 409 を返し、1通目を上書きしない", async () => {
      const { firestore, creates } = createFirestoreMock();
      await send({ slot: "morning", items: [ITEM] }, { firestore });
      expect((await send({ slot: "morning", items: [] }, { firestore })).code).toBe(409);
      expect((await send({ slot: "evening", items: [] }, { firestore })).code).toBe(200);
      expect(creates.map((create) => create.id)).toEqual(["2026-12-31_morning", "2026-12-31_evening"]);
      expect(creates[0].data.description).toContain(ITEM.text);
    });

    it("dry_run では検証だけを行い、枠を使わない", async () => {
      const { firestore, creates } = createFirestoreMock();
      const result = await send({ slot: "morning", items: [], dry_run: true }, { firestore });
      expect(result.code).toBe(200);
      expect(result.body).toContain("not saved");
      expect(creates).toHaveLength(0);
    });

    it("保存に失敗したら 500 を返し、原因を応答に出さない", async () => {
      const { firestore } = createFirestoreMock(
        Object.assign(new Error("14 UNAVAILABLE: internal detail"), { code: 14 }),
      );
      const result = await send({ slot: "morning", items: [ITEM] }, { firestore });
      expect(result).toEqual({ code: 500, body: "Failed to save" });
      expect(logs.join("\n")).toContain("UNAVAILABLE");
    });

    it("ログに本文と出どころの名前を出さない", async () => {
      await send({ slot: "morning", items: [ITEM] });
      await send({ slot: "morning", items: [{ ...ITEM, category: "秘密の分類" }] });
      expect(logs.length).toBeGreaterThan(0);
      for (const secret of [ITEM.text, ITEM.source_name, "秘密の分類", TOKEN]) {
        expect(logs.join("\n")).not.toContain(secret);
      }
    });
  });

  describe("parseMuseMessage", () => {
    const parseItems = (items: unknown) => parseMuseMessage({ slot: "morning", items });
    const parseText = (text: unknown) => parseItems([{ ...ITEM, text }]);

    it.each([
      ["オブジェクトでない本文", "text"],
      ["null", null],
      ["配列", []],
      ["枠の名前が無い", { items: [] }],
      ["知らない枠", { slot: "noon", items: [] }],
      ["items が無い", { slot: "morning" }],
      ["items が配列でない", { slot: "morning", items: ITEM }],
      ["文字列の dry_run", { slot: "morning", items: [], dry_run: "true" }],
      ["件数の超過", { slot: "morning", items: Array(MUSE_LIMITS.items + 1).fill(ITEM) }],
      ["項目がオブジェクトでない", { slot: "morning", items: ["text"] }],
      ["知らない分類", { slot: "morning", items: [{ ...ITEM, category: "weather" }] }],
      ["知らない出どころ", { slot: "morning", items: [{ ...ITEM, source: "sns" }] }],
    ])("%s を拒む", async (_label, body) => {
      expect(parseMuseMessage(body).ok).toBe(false);
      expect((await send(body)).code).toBe(400);
    });

    it("本文は上限ちょうどまで受け付け、超えたものと空のものを拒む", () => {
      // 絵文字も1文字と数える
      expect(parseText("🚃".repeat(MUSE_LIMITS.text)).ok).toBe(true);
      expect(parseText("あ".repeat(MUSE_LIMITS.text + 1)).ok).toBe(false);
      for (const text of ["", " \n\t", 1, undefined]) {
        expect(parseText(text).ok).toBe(false);
      }
    });

    it("改行と制御文字を空白にまとめる", () => {
      const result = parseText("  1行目\n\n## 見出し\u0000\u200b続き\r\n");
      expect(result).toMatchObject({ ok: true, message: { items: [{ text: "1行目 ## 見出し 続き" }] } });
    });

    it("時刻を JST の表記へそろえ、時差の無いものを拒む", () => {
      const parseTimeOf = (checked_at: unknown) => parseItems([{ ...ITEM, checked_at }]);
      for (const time of ["2026-12-30T18:55:00Z", "2026-12-31T03:55+09:00", "2026-12-30T18:55:00.123Z"]) {
        expect(parseTimeOf(time)).toMatchObject({
          ok: true,
          message: { items: [{ checked_at: "2026-12-31T03:55:00+09:00" }] },
        });
      }
      for (const time of ["2026-12-31T03:55:00", "2026-12-31", "4時ごろ", "2026-13-01T00:00:00Z", 0, undefined]) {
        expect(parseTimeOf(time).ok).toBe(false);
      }
      // Date.parse が翌月へ繰り上げる、暦に無い日付
      for (const time of ["2026-02-30T00:00:00Z", "2026-04-31T10:00:00+09:00"]) {
        expect(parseTimeOf(time).ok).toBe(false);
      }
    });

    it("決めた項目だけを残し、任意の項目は付いているときだけ入れる", () => {
      const { source_name: _omitted, ...required } = ITEM;
      expect(parseItems([{ ...required, source_name: null, url: "https://example.com" }])).toEqual({
        ok: true,
        message: { slot: "morning", items: [required], dryRun: false },
      });
      expect(
        parseItems([{ ...ITEM, source_updated_at: "2026-12-31T03:50:00+09:00" }]),
      ).toMatchObject({ message: { items: [{ source_updated_at: "2026-12-31T03:50:00+09:00" }] } });
    });
  });

  it("ID の日付は JST で決まる", () => {
    expect(buildMuseDocId(new Date("2026-12-31T14:59:59Z"), "evening")).toBe("2026-12-31_evening");
    expect(buildMuseDocId(new Date("2026-12-31T15:00:00Z"), "morning")).toBe("2027-01-01_morning");
  });

  describe("Muse 向けの手順書（muse/instructions.md）との一致", () => {
    const instructions = readFileSync(
      resolve(__dirname, "../../../muse/instructions.md"),
      "utf-8",
    );
    const examples = [...instructions.matchAll(/```json\n([\s\S]*?)```/g)].map((match) =>
      JSON.parse(match[1]),
    );

    it("本文の例は、すべて受け付けられる", () => {
      expect(examples.length).toBeGreaterThan(0);
      for (const example of examples) {
        expect(parseMuseMessage(example)).toMatchObject({ ok: true });
      }
    });

    it("分類・出どころ・件数の上限が、受け側と一致する", () => {
      for (const value of [...MUSE_CATEGORIES, ...MUSE_SOURCES]) {
        expect(instructions).toContain(`\`${value}\``);
      }
      expect(instructions).toContain(`最大${MUSE_LIMITS.items}件`);
      expect(instructions).toContain(`${MUSE_LIMITS.sourceName}字以内`);
    });
  });
});
