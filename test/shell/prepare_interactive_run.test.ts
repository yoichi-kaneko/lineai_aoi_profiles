/**
 * 対話起動の開始前処理 `prepare_interactive_run.sh` を検証する。
 *
 * モードの判定・run_logs の確認（`pnpm exec tsx src/firebase/*.ts`）と `flock` はスタブへ差し替え、
 * Firestore には接続しない。`refresh_tmp.sh` は本物を呼ぶ薄いラッパーに置き換え、呼ばれた順序を
 * `events.txt` に記録する。スクリプトは自身のディレクトリへ cd するため、テストごとに一時
 * ディレクトリへ複製し、リポジトリの `tmp/` には触れない。
 */

import { execFileSync, spawnSync } from "child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "fs";
import { tmpdir } from "os";
import { join, resolve } from "path";
import { fileURLToPath } from "url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const REPO_ROOT = resolve(fileURLToPath(new URL(".", import.meta.url)), "../..");
const describeShell = process.platform === "win32" ? describe.skip : describe;

/** 先行する実行が使っている体の一時ファイル。中断時はこれが残っていなければならない。 */
const IN_USE_FILE = "line_message.txt";
const IN_USE_CONTENT = "先行する実行のファイル";

let workDir: string;

function writeExecutable(path: string, lines: string[]): void {
  writeFileSync(path, lines.join("\n"), "utf-8");
  chmodSync(path, 0o755);
}

function setupWorkDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "aoi-interactive-"));
  copyFileSync(join(REPO_ROOT, "prepare_interactive_run.sh"), join(dir, "prepare_interactive_run.sh"));
  copyFileSync(join(REPO_ROOT, "refresh_tmp.sh"), join(dir, "refresh_tmp_real.sh"));
  mkdirSync(join(dir, "tmp"), { recursive: true });
  writeFileSync(join(dir, "tmp", IN_USE_FILE), IN_USE_CONTENT, "utf-8");

  // 本物の掃除を呼びつつ、呼ばれたことを記録する。STUB_REFRESH_EXIT で掃除の失敗を再現する
  writeExecutable(join(dir, "refresh_tmp.sh"), [
    "#!/bin/bash",
    'echo "refresh" >> "$(dirname "$0")/events.txt"',
    'if [ "${STUB_REFRESH_EXIT:-0}" -ne 0 ]; then exit "$STUB_REFRESH_EXIT"; fi',
    'exec bash "$(dirname "$0")/refresh_tmp_real.sh"',
  ]);

  // pnpm exec tsx src/firebase/<script>.ts の差し替え。Firestore へは接続しない
  writeExecutable(join(dir, "pnpm"), [
    "#!/bin/bash",
    'echo "pnpm $*" >> "$(dirname "$0")/events.txt"',
    'case "$3" in',
    "  src/firebase/determine_daily_mode.ts)",
    '    if [ "${STUB_DAILY_MODE_EXIT:-0}" -ne 0 ]; then',
    '      echo "現在の Asia/Tokyo 時刻に該当するデイリーモードがありません。" >&2',
    '      exit "$STUB_DAILY_MODE_EXIT"',
    "    fi",
    '    echo "${STUB_DAILY_MODE-night}"',
    "    ;;",
    '  src/firebase/check_weekly_window.ts) exit "${STUB_WEEKLY_WINDOW_EXIT:-0}" ;;',
    "  src/firebase/has_log.ts)",
    '    echo "${STUB_HAS_LOG-false}"',
    '    exit "${STUB_HAS_LOG_EXIT:-0}"',
    "    ;;",
    "esac",
    "exit 0",
  ]);

  // flock の差し替え。STUB_FLOCK_BUSY=1 で「他の実行が使用中」を再現する
  writeExecutable(join(dir, "flock"), [
    "#!/bin/bash",
    'echo "flock $*" >> "$(dirname "$0")/events.txt"',
    'if [ "${STUB_FLOCK_BUSY:-0}" = "1" ]; then exit 1; fi',
    "exit 0",
  ]);

  return dir;
}

function run(
  args: string[],
  env: Record<string, string> = {}
): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync("bash", [join(workDir, "prepare_interactive_run.sh"), ...args], {
    env: {
      ...process.env,
      PATH: `${workDir}${process.env.PATH ? `:${process.env.PATH}` : ""}`,
      ...env,
    },
    encoding: "utf-8",
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

function events(): string[] {
  try {
    return readFileSync(join(workDir, "events.txt"), "utf-8").split("\n").filter(Boolean);
  } catch {
    return [];
  }
}

function inUseFileRemains(): boolean {
  const path = join(workDir, "tmp", IN_USE_FILE);
  return existsSync(path) && readFileSync(path, "utf-8") === IN_USE_CONTENT;
}

function hasSystemFlock(): boolean {
  try {
    execFileSync("bash", ["-c", "command -v flock"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

/** 中断したときに共通して確かめること：掃除せず、モードと日付を出さない */
function expectStoppedBeforeCleaning(result: { status: number | null; stdout: string }): void {
  expect(result.status).not.toBe(0);
  expect(result.stdout).toBe("");
  expect(inUseFileRemains()).toBe(true);
  expect(events()).not.toContain("refresh");
}

/** 準備が終わったときの出力（mode / date）を読み取る */
function parseReady(stdout: string): { mode: string; date: string } {
  const lines = stdout.split("\n").filter(Boolean);
  expect(lines).toHaveLength(2);
  const [modeLine, dateLine] = lines;
  expect(modeLine).toMatch(/^mode=/);
  expect(dateLine).toMatch(/^date=\d{4}-\d{2}-\d{2}$/);
  return { mode: modeLine.slice("mode=".length), date: dateLine.slice("date=".length) };
}

beforeEach(() => {
  workDir = setupWorkDir();
});

afterEach(() => {
  rmSync(workDir, { recursive: true, force: true });
});

describeShell("prepare_interactive_run.sh の daily", () => {
  it("時間帯からモードを判定してから、ロックの内側で一度だけ掃除する", () => {
    const result = run(["daily"], { STUB_DAILY_MODE: "night" });

    expect(result.status).toBe(0);
    expect(parseReady(result.stdout).mode).toBe("night");
    expect(inUseFileRemains()).toBe(false);
    expect(events()).toEqual([
      "pnpm exec tsx src/firebase/determine_daily_mode.ts",
      "flock -n 9",
      "refresh",
    ]);
  });

  it("該当する時間帯が無ければ、tmp/ に触れずに中断する", () => {
    const result = run(["daily"], { STUB_DAILY_MODE_EXIT: "1" });

    expectStoppedBeforeCleaning(result);
    expect(result.stderr).toContain("デイリーモード");
    expect(events().some((line) => line.startsWith("flock"))).toBe(false);
  });

  it.each(["weekly", "scribe", ""])("判定結果が日次のモード以外 (%j) なら中断する", (mode) => {
    const result = run(["daily"], { STUB_DAILY_MODE: mode });

    expectStoppedBeforeCleaning(result);
    expect(result.stderr).toContain("想定外");
  });
});

describeShell("prepare_interactive_run.sh の scribe", () => {
  it("時間帯の判定も run_logs の確認もせず、掃除して scribe を返す", () => {
    const result = run(["scribe"]);

    expect(result.status).toBe(0);
    expect(parseReady(result.stdout).mode).toBe("scribe");
    expect(inUseFileRemains()).toBe(false);
    expect(events()).toEqual(["flock -n 9", "refresh"]);
  });
});

describeShell("prepare_interactive_run.sh の weekly", () => {
  it("時間帯と同じ日付の run_logs を確かめてから、ロックの内側で掃除する", () => {
    const result = run(["weekly"]);

    expect(result.status).toBe(0);
    const { mode, date } = parseReady(result.stdout);
    expect(mode).toBe("weekly");
    expect(inUseFileRemains()).toBe(false);
    expect(events()).toEqual([
      "pnpm exec tsx src/firebase/check_weekly_window.ts",
      `pnpm exec tsx src/firebase/has_log.ts ${date} weekly`,
      "flock -n 9",
      "refresh",
    ]);
  });

  it("判定の途中で日付が変わっても、判定が通ったあとの日付で run_logs を確かめて出力する", () => {
    // 日曜の深夜に起動し、時間帯の判定の間に月曜へ変わった状況を、date の差し替えで再現する
    writeFileSync(join(workDir, "dates.txt"), "2026-12-20\n2026-12-21\n", "utf-8");
    writeExecutable(join(workDir, "date"), [
      "#!/bin/bash",
      'f="$(dirname "$0")/dates.txt"',
      'head -n 1 "$f"',
      'tail -n +2 "$f" > "$f.next" && mv "$f.next" "$f"',
    ]);

    const result = run(["weekly"]);

    expect(result.status).toBe(0);
    expect(parseReady(result.stdout).date).toBe("2026-12-21");
    expect(events()).toContain("pnpm exec tsx src/firebase/has_log.ts 2026-12-21 weekly");
  });

  it("時間帯の外では run_logs も確かめず、tmp/ に触れずに中断する", () => {
    const result = run(["weekly"], { STUB_WEEKLY_WINDOW_EXIT: "1" });

    expectStoppedBeforeCleaning(result);
    expect(result.stderr).toContain("月曜 00:00-04:59");
    expect(events().some((line) => line.includes("has_log.ts"))).toBe(false);
  });

  it("同じ日付の run_logs があれば、実行済みとして tmp/ に触れずに中断する", () => {
    const result = run(["weekly"], { STUB_HAS_LOG: "true" });

    expectStoppedBeforeCleaning(result);
    expect(result.stderr).toContain("実行済み");
  });

  it("run_logs の確認に失敗したら、その終了コードで tmp/ に触れずに中断する", () => {
    const result = run(["weekly"], { STUB_HAS_LOG: "", STUB_HAS_LOG_EXIT: "124" });

    expectStoppedBeforeCleaning(result);
    expect(result.status).toBe(124);
    expect(result.stderr).toContain("run_logs の確認に失敗");
  });

  it("run_logs の確認結果が true / false 以外なら中断する", () => {
    const result = run(["weekly"], { STUB_HAS_LOG: "" });

    expectStoppedBeforeCleaning(result);
    expect(result.stderr).toContain("想定外");
  });
});

describeShell("prepare_interactive_run.sh の起動種別", () => {
  it.each([[[]], [["night"]], [["talk"]], [["morning"]]])(
    "未対応の起動種別 (%j) は何も確かめずに中断する",
    (args) => {
      const result = run(args);

      expectStoppedBeforeCleaning(result);
      expect(result.stderr).toContain("未対応の起動種別");
      expect(events()).toEqual([]);
    }
  );
});

describeShell("prepare_interactive_run.sh の作業領域", () => {
  it.each(["daily", "scribe", "weekly"])(
    "%s: 他の実行がロックを持っていれば、掃除せずに中断する",
    (kind) => {
      const result = run([kind], { STUB_FLOCK_BUSY: "1" });

      expectStoppedBeforeCleaning(result);
      expect(result.stderr).toContain("使用中");
    }
  );

  it("掃除に失敗したら、掃除の失敗と分かるように伝えて、モードと日付を出さずに中断する", () => {
    const result = run(["scribe"], { STUB_REFRESH_EXIT: "1" });

    expect(result.status).not.toBe(0);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("tmp/ の掃除に失敗しました");
    expect(events()).toContain("refresh");
  });

  it("掃除はロックファイルを消さない", () => {
    writeFileSync(join(workDir, "tmp", ".runner.lock"), "", "utf-8");

    const result = run(["scribe"]);

    expect(result.status).toBe(0);
    expect(existsSync(join(workDir, "tmp", ".runner.lock"))).toBe(true);
  });

  it("本物の flock で他の実行がロックを持っていれば、掃除せずに中断する", () => {
    if (!hasSystemFlock()) return;
    rmSync(join(workDir, "flock"));

    // 別プロセスがロックを保持している状態で、開始前処理を走らせる
    const script = [
      `exec 8>"${join(workDir, "tmp", ".runner.lock")}"`,
      "flock -n 8 || exit 99",
      `PATH="${workDir}:$PATH" bash "${join(workDir, "prepare_interactive_run.sh")}" scribe`,
      'echo "rc=$?"',
    ].join("\n");
    const out = execFileSync("bash", ["-c", script], {
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "pipe"],
    });

    expect(out).toContain("rc=1");
    expect(out).not.toContain("mode=");
    expect(inUseFileRemains()).toBe(true);
    expect(events()).not.toContain("refresh");
  });

  it("本物の flock でロックが空いていれば、掃除して準備を終える", () => {
    if (!hasSystemFlock()) return;
    rmSync(join(workDir, "flock"));

    const result = run(["scribe"]);

    expect(result.status).toBe(0);
    expect(parseReady(result.stdout).mode).toBe("scribe");
    expect(inUseFileRemains()).toBe(false);
  });

  it("flock が無い環境では、警告したうえで掃除して準備を終える", () => {
    if (hasSystemFlock()) return;
    rmSync(join(workDir, "flock"));

    const result = run(["scribe"]);

    expect(result.status).toBe(0);
    expect(parseReady(result.stdout).mode).toBe("scribe");
    expect(result.stderr).toContain("[WARN] flock が見つからない");
    expect(inUseFileRemains()).toBe(false);
  });
});
