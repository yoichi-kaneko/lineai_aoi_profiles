/**
 * Firestore の `date` フィールドが表す「暦日」の扱いをそろえる。
 *
 * `date` は登録した時刻ではなく、記録の対象となる JST の暦日を表すラベルである
 * （登録した時刻は `createdAt` が持つ）。CLI が新しく書き込む値は、LINE Webhook
 * （`functions/src/lib/jstDate.ts`）に合わせて「JST の年月日を UTC 00:00 で表した時刻」にする。
 * いずれの関数も実行環境のタイムゾーン（`TZ`）に依存しない。
 *
 * 読み取りは、JST のその日の 00:00 から翌日 00:00 の手前までを範囲とする。CLI が過去に
 * 実行環境のローカル午前0時で書いた値（東京の環境なら JST 00:00、UTC の環境なら UTC 00:00）は、
 * どちらもこの範囲に入るため、既存のデータを書き換えずに同じ暦日として拾える。
 */

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Firestore の Timestamp が表せる最も早い時刻（0001-01-01T00:00:00Z）。
 * `Date.UTC` は 0〜99 年を 1900 年代と解釈するため、ミリ秒の値で持つ。
 */
const FIRESTORE_MIN_TIMESTAMP_MS = -62135596800 * 1000;

/** 暦日の指定が不正なときの例外。CLI では引数の指定ミスとして扱う。 */
export class CalendarDateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CalendarDateError";
  }
}

/**
 * "YYYY-MM-DD" を検証し、その暦日の UTC 00:00 を返す。
 *
 * 形式が違う場合と、存在しない日付（2026-02-30 など。`Date` では翌月へ繰り上がる）の場合は
 * {@link CalendarDateError} を投げる。0000 年は Firestore の Timestamp で表せないため、
 * 同じく {@link CalendarDateError} を投げる。
 */
function parseCalendarDateToUtcMs(ymd: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
    throw new CalendarDateError("日付は YYYY-MM-DD 形式で指定してください");
  }

  const [year, month, day] = ymd.split("-").map(Number);
  if (year < 1) {
    throw new CalendarDateError("日付は 0001-01-01 以降を指定してください");
  }

  const date = new Date(0);
  // Date.UTC は 0〜99 年を 1900 年代と解釈するため、setUTCFullYear で年をそのまま設定する
  date.setUTCFullYear(year, month - 1, day);

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new CalendarDateError("日付が不正です。存在する日付を YYYY-MM-DD 形式で指定してください");
  }

  return date.getTime();
}

/**
 * 書き込み用。JST の暦日 "YYYY-MM-DD" を、Firestore の `date` に保存する値
 * （その年月日の UTC 00:00）へ変換する。不正な指定は {@link CalendarDateError} を投げる。
 */
export function toStoredCalendarDate(ymd: string): Date {
  return new Date(parseCalendarDateToUtcMs(ymd));
}

/** JST の暦日の範囲。`date >= start` かつ `date < endBefore` で絞り込む。 */
export interface JstCalendarDateRange {
  /** `dateFrom` の JST 00:00 */
  start: Date;
  /** `dateTo` の翌日の JST 00:00（この時刻は含まない） */
  endBefore: Date;
}

/**
 * 読み取り用。JST の暦日 `dateFrom` の 00:00 から、`dateTo` の翌日 00:00 の手前までを返す。
 *
 * 新しい表現（UTC 00:00）と、CLI が東京の環境で書いた旧表現（JST 00:00）の両方を拾う。
 * 不正な指定と、`dateFrom` が `dateTo` より後の場合は {@link CalendarDateError} を投げる。
 */
export function resolveJstCalendarDateRange(dateFrom: string, dateTo: string): JstCalendarDateRange {
  const fromUtcMs = parseCalendarDateToUtcMs(dateFrom);
  const toUtcMs = parseCalendarDateToUtcMs(dateTo);

  if (fromUtcMs > toUtcMs) {
    throw new CalendarDateError("dateFrom は dateTo 以前の日付を指定してください");
  }

  return {
    // 0001-01-01 の JST 00:00 は Timestamp の下限より前になるため、下限で切り詰める。
    // 下限より前の値は Firestore に保存できないので、切り詰めても拾い漏れは生じない
    start: new Date(Math.max(fromUtcMs - JST_OFFSET_MS, FIRESTORE_MIN_TIMESTAMP_MS)),
    endBefore: new Date(toUtcMs + DAY_MS - JST_OFFSET_MS),
  };
}
