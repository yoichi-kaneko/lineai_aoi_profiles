/**
 * Firestore の `date`（JST の暦日）の読み書きが、実行環境のタイムゾーンによらず一致することを検証する。
 *
 * Firestore には接続せず、書き込み側（`put_doc` の組み立て）と読み取り側（`get_docs` の範囲）を
 * それぞれ別のタイムゾーンで動かし、Firestore の `>=` / `<` と同じ境界で照合する。
 * 旧表現（CLI が実行環境のローカル午前0時で書いた値）は、旧実装と同じ `new Date(y, m - 1, d)` を
 * そのタイムゾーンで評価して作る。
 */

import { Timestamp } from "firebase-admin/firestore";
import { afterEach, describe, expect, it } from "vitest";
import {
  CalendarDateError,
  resolveJstCalendarDateRange,
  toStoredCalendarDate,
  type JstCalendarDateRange,
} from "../../src/firebase/calendarDate.js";
import { resolveDateRange } from "../../src/firebase/get_docs.js";
import { buildStoredDoc } from "../../src/firebase/put_doc.js";

const ORIGINAL_TZ = process.env.TZ;
const TIME_ZONES = ["Asia/Tokyo", "UTC"] as const;

/** `fn` の間だけ実行環境のタイムゾーンを切り替える。 */
function inTimeZone<T>(timeZone: string, fn: () => T): T {
  const previous = process.env.TZ;
  process.env.TZ = timeZone;
  try {
    return fn();
  } finally {
    if (previous === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = previous;
    }
  }
}

/** 旧実装の CLI が、そのタイムゾーンで `date` に書いていた値（ローカル午前0時）。 */
function legacyStoredDate(ymd: string, timeZone: string): Date {
  return inTimeZone(timeZone, () => {
    const [year, month, day] = ymd.split("-").map(Number);
    return new Date(year, month - 1, day);
  });
}

/** Firestore の `where("date", ">=", start).where("date", "<", endBefore)` と同じ境界で絞る。 */
function selectInRange<T extends { date: Date }>(docs: readonly T[], range: JstCalendarDateRange): T[] {
  return docs.filter(
    (doc) =>
      doc.date.getTime() >= range.start.getTime() && doc.date.getTime() < range.endBefore.getTime()
  );
}

afterEach(() => {
  if (ORIGINAL_TZ === undefined) {
    delete process.env.TZ;
  } else {
    process.env.TZ = ORIGINAL_TZ;
  }
});

describe("テストの前提", () => {
  it("実行中にタイムゾーンを切り替えられる", () => {
    expect(inTimeZone("Asia/Tokyo", () => new Date(2026, 0, 1).getTimezoneOffset())).toBe(-540);
    expect(inTimeZone("UTC", () => new Date(2026, 0, 1).getTimezoneOffset())).toBe(0);
  });
});

describe("toStoredCalendarDate", () => {
  it.each(TIME_ZONES)("%s の環境でも、JST の暦日を UTC 00:00 で表す", (timeZone) => {
    expect(inTimeZone(timeZone, () => toStoredCalendarDate("2026-12-15")).toISOString()).toBe(
      "2026-12-15T00:00:00.000Z"
    );
  });

  it.each([
    ["月末（31日）", "2026-01-31", "2026-01-31T00:00:00.000Z"],
    ["月末（30日）", "2026-04-30", "2026-04-30T00:00:00.000Z"],
    ["年末", "2026-12-31", "2026-12-31T00:00:00.000Z"],
    ["年始", "2027-01-01", "2027-01-01T00:00:00.000Z"],
    ["うるう日", "2024-02-29", "2024-02-29T00:00:00.000Z"],
  ])("%sを受け付ける", (_label, ymd, expected) => {
    expect(toStoredCalendarDate(ymd).toISOString()).toBe(expected);
  });

  it.each([
    ["平年の2月29日", "2026-02-29"],
    ["2月30日", "2026-02-30"],
    ["30日までの月の31日", "2026-04-31"],
    ["13月", "2026-13-01"],
    ["0月", "2026-00-10"],
    ["0日", "2026-01-00"],
  ])("存在しない日付（%s）は繰り上げずに拒否する", (_label, ymd) => {
    expect(() => toStoredCalendarDate(ymd)).toThrow(CalendarDateError);
    expect(() => toStoredCalendarDate(ymd)).toThrow(/存在する日付/);
  });

  it.each(["2026-1-1", "2026/01/01", "", "2026-01-01T00:00", "20260101"])(
    "形式が違う値（%j）は拒否する",
    (ymd) => {
      expect(() => toStoredCalendarDate(ymd)).toThrow(/YYYY-MM-DD/);
    }
  );

  it.each([
    ["最も早い日付", "0001-01-01", "0001-01-01T00:00:00.000Z"],
    ["最も遅い日付", "9999-12-31", "9999-12-31T00:00:00.000Z"],
  ])("%sも Firestore の Timestamp として保存できる", (_label, ymd, expected) => {
    const stored = toStoredCalendarDate(ymd);

    expect(stored.toISOString()).toBe(expected);
    expect(() => Timestamp.fromDate(stored)).not.toThrow();
  });

  it("Timestamp で表せない 0000 年は拒否する", () => {
    expect(() => toStoredCalendarDate("0000-01-01")).toThrow(CalendarDateError);
    expect(() => toStoredCalendarDate("0000-01-01")).toThrow(/0001-01-01 以降/);
  });
});

describe("resolveJstCalendarDateRange", () => {
  it.each(TIME_ZONES)("%s の環境でも、JST の 00:00 から翌日 00:00 の手前までを返す", (timeZone) => {
    const range = inTimeZone(timeZone, () => resolveJstCalendarDateRange("2026-12-15", "2026-12-15"));

    expect(range.start.toISOString()).toBe("2026-12-14T15:00:00.000Z");
    expect(range.endBefore.toISOString()).toBe("2026-12-15T15:00:00.000Z");
  });

  it("年末をまたぐ範囲は、翌年1月1日の JST 00:00 の手前までにする", () => {
    const range = resolveJstCalendarDateRange("2026-12-31", "2026-12-31");

    expect(range.start.toISOString()).toBe("2026-12-30T15:00:00.000Z");
    expect(range.endBefore.toISOString()).toBe("2026-12-31T15:00:00.000Z");
  });

  it("うるう日の翌日は3月1日として扱う", () => {
    const range = resolveJstCalendarDateRange("2024-02-28", "2024-02-29");

    expect(range.start.toISOString()).toBe("2024-02-27T15:00:00.000Z");
    expect(range.endBefore.toISOString()).toBe("2024-02-29T15:00:00.000Z");
  });

  it("dateFrom が dateTo より後なら拒否する", () => {
    expect(() => resolveJstCalendarDateRange("2026-12-16", "2026-12-15")).toThrow(
      /dateFrom は dateTo 以前/
    );
  });

  it("存在しない日付は拒否する", () => {
    expect(() => resolveJstCalendarDateRange("2026-02-28", "2026-02-29")).toThrow(CalendarDateError);
  });

  it("最も早い日付の開始は Timestamp の下限で切り詰め、その日の保存値を含める", () => {
    const range = resolveJstCalendarDateRange("0001-01-01", "0001-01-01");

    expect(range.start.toISOString()).toBe("0001-01-01T00:00:00.000Z");
    expect(range.endBefore.toISOString()).toBe("0001-01-01T15:00:00.000Z");
    expect(() => Timestamp.fromDate(range.start)).not.toThrow();
    expect(() => Timestamp.fromDate(range.endBefore)).not.toThrow();
    expect(selectInRange([{ date: toStoredCalendarDate("0001-01-01") }], range)).toHaveLength(1);
  });

  it("最も遅い日付の範囲も Timestamp として渡せる", () => {
    const range = resolveJstCalendarDateRange("9999-12-31", "9999-12-31");

    expect(range.start.toISOString()).toBe("9999-12-30T15:00:00.000Z");
    expect(range.endBefore.toISOString()).toBe("9999-12-31T15:00:00.000Z");
    expect(() => Timestamp.fromDate(range.start)).not.toThrow();
    expect(() => Timestamp.fromDate(range.endBefore)).not.toThrow();
  });

  it("JST の深夜（23:59:59.999）はその日に含め、翌日 00:00 は含めない", () => {
    const range = resolveJstCalendarDateRange("2026-12-15", "2026-12-15");
    const docs = [
      { label: "当日 00:00 JST", date: new Date("2026-12-14T15:00:00.000Z") },
      { label: "当日 23:59:59.999 JST", date: new Date("2026-12-15T14:59:59.999Z") },
      { label: "翌日 00:00 JST", date: new Date("2026-12-15T15:00:00.000Z") },
      { label: "前日 23:59:59.999 JST", date: new Date("2026-12-14T14:59:59.999Z") },
    ];

    expect(selectInRange(docs, range).map((doc) => doc.label)).toEqual([
      "当日 00:00 JST",
      "当日 23:59:59.999 JST",
    ]);
  });
});

describe("書き込みと読み取りの環境が異なる場合", () => {
  const TARGET = "2026-12-15";
  const NEIGHBORS = ["2026-12-14", TARGET, "2026-12-16"];

  /** 前日・当日・翌日について、旧表現（東京・UTC）と新しい表現を混ぜた記録 */
  function mixedDocs(writerTimeZone: string) {
    return NEIGHBORS.flatMap((ymd) => [
      { ymd, kind: "旧表現（東京の CLI）", date: legacyStoredDate(ymd, "Asia/Tokyo") },
      { ymd, kind: "旧表現（UTC の CLI・Webhook）", date: legacyStoredDate(ymd, "UTC") },
      {
        ymd,
        kind: "新しい表現",
        date: inTimeZone(writerTimeZone, () =>
          buildStoredDoc(ymd, "本文", "from_aoi", new Date()).date.toDate()
        ),
      },
    ]);
  }

  it.each(
    TIME_ZONES.flatMap((writer) => TIME_ZONES.map((reader) => [writer, reader] as const))
  )("%s で書き %s で読んでも、対象日の記録だけを取得する", (writer, reader) => {
    const docs = mixedDocs(writer);
    const { startDate, endBefore } = inTimeZone(reader, () => resolveDateRange(TARGET, TARGET));

    const selected = selectInRange(docs, { start: startDate, endBefore });

    expect(selected.map((doc) => doc.ymd)).toEqual([TARGET, TARGET, TARGET]);
    expect(selected.map((doc) => doc.kind)).toEqual([
      "旧表現（東京の CLI）",
      "旧表現（UTC の CLI・Webhook）",
      "新しい表現",
    ]);
  });

  it.each(TIME_ZONES)("%s で読む複数日の範囲は、端の前日・翌日を含めない", (reader) => {
    const docs = [
      ...mixedDocs("Asia/Tokyo"),
      { ymd: "2026-12-13", kind: "旧表現（東京の CLI）", date: legacyStoredDate("2026-12-13", "Asia/Tokyo") },
      { ymd: "2026-12-17", kind: "旧表現（東京の CLI）", date: legacyStoredDate("2026-12-17", "Asia/Tokyo") },
    ];
    const { startDate, endBefore } = inTimeZone(reader, () =>
      resolveDateRange("2026-12-14", "2026-12-16")
    );

    const selected = selectInRange(docs, { start: startDate, endBefore });

    expect(new Set(selected.map((doc) => doc.ymd))).toEqual(new Set(NEIGHBORS));
    expect(selected).toHaveLength(9);
  });
});

describe("buildStoredDoc", () => {
  it("登録時刻（createdAt）は午前0時に丸めない", () => {
    const now = new Date("2026-12-15T14:59:59.999Z");

    const doc = buildStoredDoc("2026-12-15", "本文", "from_aoi", now);

    expect(doc.date.toDate().toISOString()).toBe("2026-12-15T00:00:00.000Z");
    expect(doc.createdAt.toDate().toISOString()).toBe("2026-12-15T14:59:59.999Z");
    expect(doc.description).toBe("本文");
    expect(doc.type).toBe("from_aoi");
  });

  it("JST の深夜に記録しても、引数の暦日で保存する", () => {
    // 2026-12-16 00:30 JST（UTC ではまだ 12-15）
    const now = new Date("2026-12-15T15:30:00.000Z");

    const doc = inTimeZone("UTC", () => buildStoredDoc("2026-12-16", "本文", "from_aoi", now));

    expect(doc.date.toDate().toISOString()).toBe("2026-12-16T00:00:00.000Z");
    expect(doc.createdAt.toDate().toISOString()).toBe("2026-12-15T15:30:00.000Z");
  });

  it("存在しない日付は繰り上げずに拒否する", () => {
    expect(() => buildStoredDoc("2026-02-30", "本文", "from_aoi", new Date())).toThrow(
      CalendarDateError
    );
  });
});
