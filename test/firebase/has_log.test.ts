/**
 * `run_logs` の記録（put_log）と実行前の確認（has_log）が、実行環境のタイムゾーンによらず
 * 同じ暦日として一致することを検証する。Firestore には接続せず、has_log が Firestore へ渡す
 * `date` の範囲と同じ境界で照合したうえで、`mode` の照合（containsRunLog）を通す。
 */

import { afterEach, describe, expect, it } from "vitest";
import {
  HasLogArgumentError,
  containsRunLog,
  resolveHasLogOptions,
} from "../../src/firebase/has_log.js";
import { buildRunLogDoc } from "../../src/firebase/put_log.js";
import type { RunLogMode } from "../../src/firebase/runLogModes.js";

const ORIGINAL_TZ = process.env.TZ;
const TIME_ZONES = ["Asia/Tokyo", "UTC"] as const;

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

/** 旧実装の put_log が、そのタイムゾーンで `date` に書いていた値（ローカル午前0時）。 */
function legacyRunLogDate(ymd: string, timeZone: string): Date {
  return inTimeZone(timeZone, () => {
    const [year, month, day] = ymd.split("-").map(Number);
    return new Date(year, month - 1, day);
  });
}

interface StoredRunLog {
  date: Date;
  mode: RunLogMode;
}

/** has_log と同じ条件（`date` の範囲 → `mode` の照合）で、記録の有無を判定する。 */
function hasLogIn(logs: readonly StoredRunLog[], date: string, mode: string, readerTimeZone: string) {
  return inTimeZone(readerTimeZone, () => {
    const options = resolveHasLogOptions([date, mode]);
    const inRange = logs.filter(
      (log) =>
        log.date.getTime() >= options.range.start.getTime() &&
        log.date.getTime() < options.range.endBefore.getTime()
    );
    return containsRunLog(inRange, options.mode);
  });
}

afterEach(() => {
  if (ORIGINAL_TZ === undefined) {
    delete process.env.TZ;
  } else {
    process.env.TZ = ORIGINAL_TZ;
  }
});

describe("resolveHasLogOptions", () => {
  it("日付と mode を受け取り、JST の1日分の範囲を組み立てる", () => {
    const options = resolveHasLogOptions(["2026-12-15", "weekly"]);

    expect(options.date).toBe("2026-12-15");
    expect(options.mode).toBe("weekly");
    expect(options.range.start.toISOString()).toBe("2026-12-14T15:00:00.000Z");
    expect(options.range.endBefore.toISOString()).toBe("2026-12-15T15:00:00.000Z");
  });

  it.each([[[]], [["2026-12-15"]], [["", "night"]]])("引数が足りなければ使用方法を示す (%j)", (argv) => {
    try {
      resolveHasLogOptions(argv);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(HasLogArgumentError);
      expect((error as HasLogArgumentError).showUsage).toBe(true);
    }
  });

  it("不正な mode を拒否する", () => {
    expect(() => resolveHasLogOptions(["2026-12-15", "talk"])).toThrow(/不正な mode/);
  });

  it.each([
    ["形式が違う日付", "2026/12/15", /YYYY-MM-DD/],
    ["存在しない日付", "2026-02-29", /存在する日付/],
  ])("%sを拒否する", (_label, date, message) => {
    expect(() => resolveHasLogOptions([date, "night"])).toThrow(HasLogArgumentError);
    expect(() => resolveHasLogOptions([date, "night"])).toThrow(message);
  });
});

describe("containsRunLog", () => {
  it("同じ mode の記録があるときだけ true を返す", () => {
    const docs = [{ mode: "morning" }, { mode: "noon" }, {}];

    expect(containsRunLog(docs, "noon")).toBe(true);
    expect(containsRunLog(docs, "night")).toBe(false);
    expect(containsRunLog([], "night")).toBe(false);
  });
});

describe("記録と確認の環境が異なる場合", () => {
  const DATE = "2026-12-14";

  it.each(
    TIME_ZONES.flatMap((writer) => TIME_ZONES.map((reader) => [writer, reader] as const))
  )("%s で記録した同じ日の run_logs を %s の確認で見つける", (writer, reader) => {
    const logs: StoredRunLog[] = [
      {
        date: inTimeZone(writer, () => buildRunLogDoc(DATE, "weekly", new Date()).date.toDate()),
        mode: "weekly",
      },
    ];

    expect(hasLogIn(logs, DATE, "weekly", reader)).toBe(true);
    expect(hasLogIn(logs, DATE, "night", reader)).toBe(false);
  });

  it.each(
    TIME_ZONES.flatMap((writer) => TIME_ZONES.map((reader) => [writer, reader] as const))
  )("旧実装が %s で記録した run_logs も %s の確認で見つける", (writer, reader) => {
    const logs: StoredRunLog[] = [{ date: legacyRunLogDate(DATE, writer), mode: "weekly" }];

    expect(hasLogIn(logs, DATE, "weekly", reader)).toBe(true);
  });

  it.each(TIME_ZONES)("%s の確認では、前日・翌日の記録を同じ日と取り違えない", (reader) => {
    const logs: StoredRunLog[] = ["2026-12-13", "2026-12-15"].flatMap((ymd) => [
      { date: legacyRunLogDate(ymd, "Asia/Tokyo"), mode: "weekly" as const },
      { date: legacyRunLogDate(ymd, "UTC"), mode: "weekly" as const },
      { date: buildRunLogDoc(ymd, "weekly", new Date()).date.toDate(), mode: "weekly" as const },
    ]);

    expect(hasLogIn(logs, DATE, "weekly", reader)).toBe(false);
  });
});

describe("buildRunLogDoc", () => {
  it("date は暦日の UTC 00:00、createdAt は記録した時刻のままにする", () => {
    const now = new Date("2026-12-14T19:45:12.345Z");

    const doc = inTimeZone("Asia/Tokyo", () => buildRunLogDoc("2026-12-15", "morning", now));

    expect(doc.date.toDate().toISOString()).toBe("2026-12-15T00:00:00.000Z");
    expect(doc.createdAt.toDate().toISOString()).toBe("2026-12-14T19:45:12.345Z");
    expect(doc.mode).toBe("morning");
  });
});
