import { resolve } from "path";
import { fileURLToPath } from "url";
import { Timestamp } from "firebase-admin/firestore";
import {
  CalendarDateError,
  resolveJstCalendarDateRange,
  type JstCalendarDateRange,
} from "./calendarDate";
import { isRunLogMode, type RunLogMode } from "./runLogModes";
import {
  finishFirestoreCli,
  handleFirestoreCliError,
  initFirestore,
  withFirestoreTimeout,
} from "./client";

/** 引数の指定ミス。CLI ではメッセージ（必要なら使用方法）を出して終了コード1で終わる。 */
export class HasLogArgumentError extends Error {
  constructor(
    message: string,
    readonly showUsage = false
  ) {
    super(message);
    this.name = "HasLogArgumentError";
  }
}

export interface HasLogOptions {
  /** 確認する JST の暦日（YYYY-MM-DD） */
  date: string;
  mode: RunLogMode;
  /** `date` の JST 00:00 から翌日 JST 00:00 の手前まで */
  range: JstCalendarDateRange;
}

/** コマンドライン引数（`<date> <mode>`）を検証する。不正な指定は {@link HasLogArgumentError} を投げる。 */
export function resolveHasLogOptions(argv: string[]): HasLogOptions {
  const [date, modeArg] = argv;

  if (!date || !modeArg) {
    throw new HasLogArgumentError("date と mode を指定してください", true);
  }

  if (!isRunLogMode(modeArg)) {
    throw new HasLogArgumentError(
      `不正な mode: "${modeArg}"。許可される値は src/firebase/runLogModes.ts の RUN_LOG_MODE を参照してください。`
    );
  }

  try {
    return { date, mode: modeArg, range: resolveJstCalendarDateRange(date, date) };
  } catch (error) {
    if (error instanceof CalendarDateError) {
      throw new HasLogArgumentError(error.message);
    }
    throw error;
  }
}

/**
 * 同じ暦日の `run_logs` に、指定したモードの記録があるかを判定する。
 *
 * Firestore 側では `date` の範囲だけで絞り、`mode` は取得後に照合する。`mode` の等価条件と
 * `date` の範囲条件を併用すると複合インデックスが必要になり、未作成の環境では確認そのものが
 * 失敗するため（1日分の `run_logs` はモードの数ほどの件数に収まる）。
 */
export function containsRunLog(docs: readonly { mode?: unknown }[], mode: RunLogMode): boolean {
  return docs.some((doc) => doc.mode === mode);
}

function printUsage() {
  console.error("使用方法: pnpm exec tsx src/firebase/has_log.ts <date(YYYY-MM-DD)> <mode>");
  console.error('例: pnpm exec tsx src/firebase/has_log.ts "2026-03-21" "night"');
}

async function main() {
  let options: HasLogOptions;
  try {
    options = resolveHasLogOptions(process.argv.slice(2));
  } catch (error) {
    if (error instanceof HasLogArgumentError) {
      if (error.showUsage) {
        printUsage();
      } else {
        console.error(error.message);
      }
      process.exit(1);
    }
    throw error;
  }

  const { mode, range } = options;

  const db = initFirestore();

  const snapshot = await withFirestoreTimeout(
    db
      .collection("run_logs")
      .where("date", ">=", Timestamp.fromDate(range.start))
      .where("date", "<", Timestamp.fromDate(range.endBefore))
      .get(),
    "run_logs の確認",
    "read"
  );

  const docs = snapshot.docs.map((doc) => doc.data() as { mode?: unknown });
  console.log(containsRunLog(docs, mode) ? "true" : "false");

  await finishFirestoreCli(db);
}

const isDirectRun =
  !!process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);

if (isDirectRun) {
  main().catch(handleFirestoreCliError);
}
