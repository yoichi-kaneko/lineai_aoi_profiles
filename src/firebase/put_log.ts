import { resolve } from "path";
import { fileURLToPath } from "url";
import { Timestamp } from "firebase-admin/firestore";
import { CalendarDateError, toStoredCalendarDate } from "./calendarDate";
import { isRunLogMode, type RunLogMode } from "./runLogModes";
import {
  finishFirestoreCli,
  handleFirestoreCliError,
  initFirestore,
  withFirestoreTimeout,
} from "./client";

/** `run_logs` に追加するドキュメント */
export interface RunLogDoc {
  /** 実行対象の JST の暦日（UTC 00:00 で表す） */
  date: Timestamp;
  mode: RunLogMode;
  /** 記録した時刻（午前0時に丸めない） */
  createdAt: Timestamp;
}

/**
 * `run_logs` に追加するドキュメントを組み立てる。
 * 日付が不正な場合は {@link CalendarDateError} を投げる。
 */
export function buildRunLogDoc(date: string, mode: RunLogMode, now: Date): RunLogDoc {
  return {
    date: Timestamp.fromDate(toStoredCalendarDate(date)),
    mode,
    createdAt: Timestamp.fromDate(now),
  };
}

async function main() {
  const date = process.argv[2];
  const modeArg = process.argv[3];

  if (!date || !modeArg) {
    console.error("使用方法: npx tsx src/firebase/put_log.ts <date(YYYY-MM-DD)> <mode>");
    console.error('例: npx tsx src/firebase/put_log.ts "2026-03-21" "night"');
    process.exit(1);
  }

  if (!isRunLogMode(modeArg)) {
    console.error(
      `不正な mode: "${modeArg}"。許可される値は src/firebase/runLogModes.ts の RUN_LOG_MODE を参照してください。`
    );
    process.exit(1);
  }
  const mode: RunLogMode = modeArg;

  let docData: RunLogDoc;
  try {
    docData = buildRunLogDoc(date, mode, new Date());
  } catch (error) {
    if (error instanceof CalendarDateError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }

  const db = initFirestore();

  const docRef = await withFirestoreTimeout(
    db.collection("run_logs").add(docData),
    "run_logs への書き込み",
    "write"
  );

  console.log(`ドキュメントを追加しました。ID: ${docRef.id}`);

  await finishFirestoreCli(db);
}

const isDirectRun =
  !!process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);

if (isDirectRun) {
  main().catch(handleFirestoreCliError);
}
