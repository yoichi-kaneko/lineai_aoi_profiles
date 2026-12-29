import dotenv from "dotenv";
import { resolve } from "path";
import { fileURLToPath } from "url";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
} from "fs";
import path from "path";
import os from "os";
import { spawn, spawnSync } from "child_process";
import { hasTimeLeft } from "../util/run_deadline";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const PROJECT_ROOT = resolve(__dirname, "../../");
dotenv.config({ path: resolve(PROJECT_ROOT, ".env"), quiet: true });

/**
 * 碧衣が生成した成果物（画像生成プロンプト・SNS投稿本文）を Codex CLI へ渡し、
 * 一往復だけレビューを受け取る。`--image` を付けると、生成した画像を1枚添付して
 * 評価を受け取る（画像生成ログへ残すための記録で、画像の作り直しには使わない）。
 *
 * このスクリプトは「補助工程」であり、碧衣の処理を止めないことを最優先する。
 * codex が未導入でも、認証切れでも、時間切れでも **常に終了コード 0** で終わり、
 * 呼び出し側は stdout の JSON の `status` を見てスキップするか反映するかを決める。
 * 終了コード 1 を返すのは引数不正（呼び出し側の誤り）のときだけ。
 */

export const REVIEW_STATUSES = [
  "ok",
  "skipped",
  "unavailable",
  "timeout",
  "error",
] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

/** codex の推論強度として受け付ける値（`model_reasoning_effort` に渡す） */
export const REVIEW_EFFORTS = [
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
] as const;
export type ReviewEffort = (typeof REVIEW_EFFORTS)[number];

/** レビュー依頼文・レビュー結果の既定の受け渡し先 */
const DEFAULT_INPUT_PATH = "tmp/codex_review_input.md";
const DEFAULT_OUTPUT_PATH = "tmp/codex_review_result.md";

/**
 * codex を動かす作業ディレクトリ（空・OS の一時領域）。
 *
 * codex の `--sandbox read-only` は**全ディスクの読み取りを許す**（v0.153.4 で実測。
 * 読み取り範囲を絞る設定キーは存在せず、ヘルプにある `sandbox_permissions` は
 * `--strict-config` で「unknown configuration field」として弾かれる）。
 * そのため作業根をリポジトリの外へ置き、codex に「このリポジトリ」を掴ませない。
 * これにより cwd を辿って AGENTS.md やソースを読みに行く動きも起こらない。
 * 依頼文側の「ファイルを読まない」指示、および下の buildChildEnv による環境変数の
 * 絞り込みと合わせた多層の防御とする。
 *
 * 実行ごとに別のディレクトリを作り、終わったら消す。別のチェックアウトの実行と重なったときに
 * 添付画像や結果が入れ替わり、別の画像への評価を受け取ることがないようにするため。
 */
const SCRATCH_DIR_PREFIX = "aoi_codex_review-";
/** codex が最終メッセージを書き出すファイル名（作業ディレクトリ内の相対名） */
const SCRATCH_OUTPUT_NAME = "codex_review_output.md";
/**
 * 添付画像を作業ディレクトリへ写すときの、拡張子を除いたファイル名。
 * リポジトリ内のパスを codex へ渡さないよう、写しを相対名で添付する。
 */
const SCRATCH_IMAGE_BASENAME = "codex_review_image";
/** 添付できる画像の拡張子 */
const IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg", ".webp"] as const;

/**
 * codex へ引き渡す環境変数の許可リスト。
 *
 * 本スクリプトは冒頭で dotenv により `.env` を `process.env` へ展開しており、
 * そのまま継承させると LINE・Todoist・Twitter などの認証情報が codex（および
 * codex のシェルツール）から見える状態になる。必要な変数だけを渡す。
 */
const CHILD_ENV_ALLOWLIST = [
  // 実行に必要な基本
  "PATH",
  "Path",
  "PATHEXT",
  "HOME",
  "USERPROFILE",
  "SystemRoot",
  "SystemDrive",
  "COMSPEC",
  "ComSpec",
  "WINDIR",
  "TEMP",
  "TMP",
  "TMPDIR",
  "APPDATA",
  "LOCALAPPDATA",
  "PROGRAMDATA",
  "USERNAME",
  "LOGNAME",
  "SHELL",
  "LANG",
  "LC_ALL",
  // codex 自身の設定・認証
  "CODEX_HOME",
  "OPENAI_API_KEY",
  // ネットワーク（EC2 のプロキシ構成を想定）
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "NO_PROXY",
  "http_proxy",
  "https_proxy",
  "no_proxy",
] as const;

/** 許可リストに載っている環境変数だけを取り出す */
export function buildChildEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const childEnv: NodeJS.ProcessEnv = {};
  for (const key of CHILD_ENV_ALLOWLIST) {
    const value = env[key];
    if (value !== undefined) {
      childEnv[key] = value;
    }
  }
  return childEnv;
}

/** 自前タイムアウトの既定値（秒）。Bash ツール既定の 300 秒の内側に収める */
const DEFAULT_TIMEOUT_SEC = 240;
/**
 * 画像の評価（`--image`）の自前タイムアウトの既定値（秒）。
 * 評価は LINE への送信を終えたあとに行う。ここで長く待つと runner の制限時間を超え、
 * モード全体のやり直しで二重送信になるおそれがあるため、レビューより短く打ち切る。
 */
const DEFAULT_IMAGE_TIMEOUT_SEC = 180;
/** 画像の評価のあと、結果を読んで画像生成ログへ記録するために残しておく時間（ミリ秒） */
const IMAGE_LOG_RESERVE_MS = 120_000;
/**
 * `setTimeout` に渡せる遅延の上限（秒）。
 * Node.js のタイマーは符号付き 32bit 整数（最大 2147483647 ms）のため、
 * それを超える秒数は受け付けず既定値へ戻す。
 */
const MAX_TIMEOUT_SEC = 2_147_483;
/** `codex --version` の確認打ち切り（ミリ秒） */
const VERSION_CHECK_TIMEOUT_MS = 10_000;
/** stderr を保持する上限（文字数）。失敗時の手掛かりとして末尾だけを残す */
const MAX_STDERR_CHARS = 2000;
/** stderr の先頭を切り捨てたときに、報告の冒頭へ添える印 */
const STDERR_TRUNCATED_MARKER = "…（先頭を省略）\n";
/** SIGTERM 後に強制終了へ切り替えるまでの猶予（ミリ秒） */
const KILL_GRACE_MS = 2000;

export interface ReviewConfig {
  enabled: boolean;
  timeoutMs: number;
  model?: string;
  effort?: ReviewEffort;
}

/** codex に何を見てもらうか。`image` は `--image` で画像を添付した評価 */
export type ReviewTarget = "text" | "image";

/**
 * `--guide` で依頼文の末尾に添えられる手順と、その中身のファイル。
 *
 * codex はリポジトリの外で動かし、ファイルを読ませないため、サードパーティの Skill の手順は
 * 本文として渡す。渡すのは文章で書かれた手順だけで、スクリプトは渡さない。
 */
const GUIDES = {
  yomiyasu: {
    directory: ".agents/skills/yomiyasu",
    files: [
      "SKILL.md",
      "references/doc-types/essay.md",
      "references/domains/essay.md",
    ],
  },
} as const;
export type GuideName = keyof typeof GUIDES;

/** 依頼文へ添える手順の1ファイル分。`name` は Skill の中での相対名 */
export interface GuideDocument {
  name: string;
  text: string;
}

export interface ParsedArgs {
  inputPath: string;
  outputPath: string;
  /** 依頼文の末尾に添える手順（`--guide` を指定したときだけ） */
  guide?: GuideName;
  /** 添付する画像のパス（`--image` を指定したときだけ） */
  imagePath?: string;
}

function isGuideName(value: string): value is GuideName {
  return Object.hasOwn(GUIDES, value);
}

function isEffort(value: string): value is ReviewEffort {
  return (REVIEW_EFFORTS as readonly string[]).includes(value);
}

/** 真偽値の環境変数を読む。否定値のときだけ false とし、未設定やそれ以外は true とする */
function isEnabled(raw: string | undefined): boolean {
  return !["false", "0", "no", "off"].includes((raw ?? "").trim().toLowerCase());
}

/** 秒数の環境変数を読む。未設定・不正な値は既定値へ落とし、不正な値は警告する */
function resolveTimeoutSec(
  env: NodeJS.ProcessEnv,
  name: string,
  defaultSec: number,
  warn: (message: string) => void,
): number {
  const raw = (env[name] ?? "").trim();
  if (raw.length === 0) return defaultSec;

  if (!/^[1-9]\d*$/.test(raw)) {
    warn(
      `${name} は 1 以上の整数で指定してください（既定の ${defaultSec} 秒を使います）: ${raw}`,
    );
    return defaultSec;
  }

  const parsed = Number(raw);
  if (parsed > MAX_TIMEOUT_SEC) {
    warn(
      `${name} は ${MAX_TIMEOUT_SEC} 秒以下で指定してください（既定の ${defaultSec} 秒を使います）: ${raw}`,
    );
    return defaultSec;
  }
  return parsed;
}

/**
 * 環境変数からレビューの設定を解決する。
 * 設定値が壊れていても例外は投げず、既定値へ落として警告に留める
 * （本番の .env の記述ミスで日次処理を止めないため）。
 *
 * 画像の評価（`image`）は、`CODEX_REVIEW_ENABLED` に加えて `CODEX_IMAGE_REVIEW_ENABLED`
 * でも止められる。打ち切り時間は `CODEX_IMAGE_REVIEW_TIMEOUT_SEC` を使う。
 */
export function resolveConfig(
  env: NodeJS.ProcessEnv,
  warn: (message: string) => void = () => {},
  target: ReviewTarget = "text",
): ReviewConfig {
  const enabled =
    isEnabled(env.CODEX_REVIEW_ENABLED) &&
    (target === "text" || isEnabled(env.CODEX_IMAGE_REVIEW_ENABLED));

  const timeoutSec =
    target === "image"
      ? resolveTimeoutSec(
          env,
          "CODEX_IMAGE_REVIEW_TIMEOUT_SEC",
          DEFAULT_IMAGE_TIMEOUT_SEC,
          warn,
        )
      : resolveTimeoutSec(env, "CODEX_REVIEW_TIMEOUT_SEC", DEFAULT_TIMEOUT_SEC, warn);

  const modelRaw = (env.CODEX_REVIEW_MODEL ?? "").trim();
  const model = modelRaw.length > 0 ? modelRaw : undefined;

  const effortRaw = (env.CODEX_REVIEW_EFFORT ?? "").trim().toLowerCase();
  let effort: ReviewEffort | undefined;
  if (effortRaw.length > 0) {
    if (isEffort(effortRaw)) {
      effort = effortRaw;
    } else {
      warn(
        `CODEX_REVIEW_EFFORT は ${REVIEW_EFFORTS.join(" / ")} のいずれかで指定してください（未指定として扱います）: ${effortRaw}`,
      );
    }
  }

  return { enabled, timeoutMs: timeoutSec * 1000, model, effort };
}

/**
 * 引数を解釈する。`--out` の指定が無ければ既定の受け渡し先を使う。
 *
 * `--image` を使うときは `--out` も必須とする。既定の受け渡し先は実行のたびに消すため、
 * 同じモードの中で先に受けたプロンプトのレビュー結果を失わせないようにする。
 */
export function parseArgs(argv: string[]): ParsedArgs {
  let inputPath: string | undefined;
  let outputPath: string | undefined;
  let imagePath: string | undefined;
  let guide: GuideName | undefined;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === "--out") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) {
        throw new Error("--out には出力ファイルのパスを指定してください");
      }
      outputPath = value;
      index += 1;
      continue;
    }

    if (arg === "--image") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) {
        throw new Error("--image には添付する画像のパスを指定してください");
      }
      if (imagePath !== undefined) {
        throw new Error("--image に指定できる画像は1枚だけです");
      }
      imagePath = value;
      index += 1;
      continue;
    }

    if (arg === "--guide") {
      const value = argv[index + 1];
      if (!value || !isGuideName(value)) {
        throw new Error(
          `--guide には ${Object.keys(GUIDES).join(" / ")} のいずれかを指定してください: ${value ?? ""}`,
        );
      }
      guide = value;
      index += 1;
      continue;
    }

    if (arg.startsWith("--")) {
      throw new Error(`不明なオプションです: ${arg}`);
    }

    if (inputPath !== undefined) {
      throw new Error(`引数が多すぎます: ${arg}`);
    }
    inputPath = arg;
  }

  if (!inputPath) {
    throw new Error("レビュー依頼文のファイルパスを指定してください");
  }

  if (imagePath !== undefined && outputPath === undefined) {
    throw new Error(
      "--image を使うときは、プロンプトのレビュー結果を消さないよう --out で別の出力先を指定してください",
    );
  }

  return {
    inputPath,
    outputPath: outputPath ?? DEFAULT_OUTPUT_PATH,
    ...(imagePath !== undefined ? { imagePath } : {}),
    ...(guide !== undefined ? { guide } : {}),
  };
}

/** 依頼文へ添える手順を読む。一部だけを添えないよう、1つでも読めなければ例外を投げる */
export function readGuide(
  name: GuideName,
  rootDir: string = PROJECT_ROOT,
): GuideDocument[] {
  const { directory, files } = GUIDES[name];
  return files.map((file) => ({
    name: file,
    text: readFileSync(resolve(rootDir, directory, file), "utf-8"),
  }));
}

/**
 * 依頼文の末尾に、手順を付録として添える。
 * 手順は見出しやコードの囲みを含む Markdown のため、囲み記号ではなく専用の行で範囲を示す。
 */
export function appendGuide(
  requestText: string,
  name: GuideName,
  documents: GuideDocument[],
): string {
  const appendix = documents.map(({ name: file, text }, index) => {
    const label = `付録 ${index + 1}/${documents.length}`;
    return `<<<${label} ここから: ${file}>>>\n${text.trimEnd()}\n<<<${label} ここまで>>>`;
  });
  return [
    requestText.trimEnd(),
    `# 付録: ${name} の推敲手順`,
    "ここから末尾までは、上の依頼文が「付録」と呼ぶ手順です。レビューの対象ではありません。使う範囲と出力の形は、依頼文の指定に従ってください。",
    ...appendix,
  ].join("\n\n") + "\n";
}

/**
 * 添付画像を作業ディレクトリへ写すときのファイル名を返す。
 * 対応していない拡張子なら例外を投げる。
 */
export function buildScratchImageName(imagePath: string): string {
  const extension = path.extname(imagePath).toLowerCase();
  if (!(IMAGE_EXTENSIONS as readonly string[]).includes(extension)) {
    throw new Error(
      `添付できる画像は ${IMAGE_EXTENSIONS.join(" / ")} です: ${imagePath}`,
    );
  }
  return `${SCRATCH_IMAGE_BASENAME}${extension}`;
}

/**
 * codex exec へ渡す引数を組み立てる。
 * 作業ディレクトリは spawn の cwd で与え、出力先は相対名で渡す
 * （空白を含むパスを引数へ載せず、Windows の shell 経由でも壊れないようにする）。
 *
 * codex の `--image` は値を複数受け取るため、直後に置いた引数を画像として読みうる。
 * 末尾の "-" を巻き込まないよう、後ろに必ず別のオプションが続く位置へ置く。
 */
export function buildCodexArgs(
  config: Pick<ReviewConfig, "model" | "effort">,
  scratchImageName?: string,
): string[] {
  const args = [
    "exec",
    "--sandbox",
    "read-only",
    "--skip-git-repo-check",
    "--ephemeral",
    ...(scratchImageName !== undefined ? ["--image", scratchImageName] : []),
    "--color",
    "never",
    "-o",
    SCRATCH_OUTPUT_NAME,
  ];

  if (config.model) {
    args.push("--model", config.model);
  }

  if (config.effort) {
    // TOML のリテラル文字列（単引用符）で渡す。cmd.exe 経由でも引用符が剥がれない
    args.push("-c", `model_reasoning_effort='${config.effort}'`);
  }

  // 末尾の "-" で、依頼文を stdin から読ませる
  args.push("-");

  return args;
}

export interface StderrTail {
  /** 保持している stderr の末尾 */
  text: string;
  /** 上限を超えて先頭を切り捨てたか */
  truncated: boolean;
}

/**
 * 保持中の stderr に新しい出力を足し、末尾の `maxChars` 文字だけを残す。
 *
 * codex exec は、受け取った依頼文の全文を処理の前に stderr へ写す。先頭を残すと
 * 依頼文の繰り返しだけで上限に達し、そのあとに出る失敗の原因が失われるため、
 * 末尾を残す。切る位置が絵文字などのサロゲートペアの途中に当たる場合は、
 * 1コード単位後ろから切って、壊れた文字を先頭に残さない。
 */
export function appendStderrTail(
  current: StderrTail,
  chunk: string,
  maxChars: number = MAX_STDERR_CHARS,
): StderrTail {
  const combined = current.text + chunk;
  if (combined.length <= maxChars) {
    return { text: combined, truncated: current.truncated };
  }
  let start = combined.length - maxChars;
  if (isLowSurrogate(combined.charCodeAt(start))) {
    start += 1;
  }
  return { text: combined.slice(start), truncated: true };
}

/** UTF-16 の下位サロゲート（サロゲートペアの後半）か */
function isLowSurrogate(codeUnit: number): boolean {
  return codeUnit >= 0xdc00 && codeUnit <= 0xdfff;
}

/** 報告へ載せる stderr を整える。先頭を切り捨てた場合はその旨の印を冒頭に添える */
export function formatStderrForReport(tail: StderrTail): string {
  const text = tail.text.trim();
  if (text.length === 0) return "";
  return tail.truncated ? `${STDERR_TRUNCATED_MARKER}${text}` : text;
}

/** プロジェクトルート外への参照（絶対パスや ../ による脱出）を拒否して絶対パスを返す */
function resolveInsideProject(filePath: string, label: string): string {
  const resolvedPath = resolve(PROJECT_ROOT, filePath);
  if (
    resolvedPath !== PROJECT_ROOT &&
    !resolvedPath.startsWith(PROJECT_ROOT + path.sep)
  ) {
    throw new Error(
      `${label}はプロジェクトルート内のパスを指定してください: ${filePath}`,
    );
  }
  return resolvedPath;
}

/**
 * 添付する画像を検証し、実体の絶対パスを返す。
 *
 * codex は、添付に指定した画像が無くても終了コード 0 で応答を返す（v0.160.1 で実測）。
 * 見ていない画像の評価が `ok` として記録されないよう、起動の前に確かめる。
 * 渡せるのは tmp/ に置いた画像だけとし、シンボリックリンク経由の脱出も拒否する。
 */
export function resolveImageFile(
  imagePath: string,
  tmpDir: string = resolve(PROJECT_ROOT, "tmp"),
  baseDir: string = PROJECT_ROOT,
): string {
  const resolvedPath = resolve(baseDir, imagePath);
  if (!resolvedPath.startsWith(tmpDir + path.sep)) {
    throw new Error(`添付する画像は tmp/ 配下のパスを指定してください: ${imagePath}`);
  }
  if (!existsSync(resolvedPath)) {
    throw new Error(`添付する画像が見つかりません: ${imagePath}`);
  }
  const realPath = realpathSync(resolvedPath);
  if (!realPath.startsWith(realpathSync(tmpDir) + path.sep)) {
    throw new Error(`添付する画像は tmp/ 配下のパスを指定してください: ${imagePath}`);
  }
  const stats = statSync(realPath);
  if (!stats.isFile() || stats.size === 0) {
    throw new Error(`添付する画像が空か、ファイルではありません: ${imagePath}`);
  }
  return realPath;
}

/**
 * 画像の評価と、そのあとの記録を、runner の制限時間までに終えられるかを判定する。
 *
 * 評価は LINE への送信後に行うため、ここで制限時間を超えると、モード全体のやり直しで
 * 同じ報告が二重に届いたり、画像生成ログが残らなかったりする。足りなければ評価を省く。
 * 打ち切り時刻が渡されていない（対話起動）、または読めない値のときは、評価してよいとする。
 */
export function hasTimeForImageReview(
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
  nowMs: number,
): boolean {
  return hasTimeLeft(env, timeoutMs + IMAGE_LOG_RESERVE_MS, nowMs);
}

/** 作業ディレクトリを消す。消せなくても、受け取った結果を失わないよう処理は続ける */
function removeScratchDir(scratchDirFullPath: string): void {
  try {
    rmSync(scratchDirFullPath, { recursive: true, force: true, maxRetries: 3 });
  } catch (error) {
    console.error(
      "codex の作業ディレクトリを削除できませんでした:",
      error instanceof Error ? error.message : String(error),
    );
  }
}

/** codex バイナリが呼び出せるかを確認する */
function isCodexAvailable(useShell: boolean): boolean {
  try {
    const result = spawnSync("codex", ["--version"], {
      env: buildChildEnv(process.env),
      shell: useShell,
      stdio: "ignore",
      windowsHide: true,
      timeout: VERSION_CHECK_TIMEOUT_MS,
    });
    // timeout 時は result.error が ETIMEDOUT になり、unavailable として扱う
    return !result.error && result.status === 0;
  } catch {
    return false;
  }
}

/** タイムアウト時に、シェル経由で起動した子孫プロセスまで確実に落とす */
function killProcessTree(pid: number): void {
  if (process.platform === "win32") {
    try {
      spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], {
        stdio: "ignore",
        windowsHide: true,
      });
      return;
    } catch {
      // taskkill が使えない場合は下の kill にフォールバックする
    }
  }
  try {
    process.kill(pid, "SIGTERM");
    setTimeout(() => {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // すでに終了している
      }
    }, KILL_GRACE_MS).unref();
  } catch {
    // すでに終了している
  }
}

interface RunResult {
  status: ReviewStatus;
  elapsedMs: number;
  stderr: StderrTail;
}

/** codex exec を起動し、依頼文を stdin へ流し込んで終了を待つ */
function runCodex(
  requestText: string,
  scratchDirFullPath: string,
  config: ReviewConfig,
  scratchImageName?: string,
): Promise<RunResult> {
  const useShell = process.platform === "win32";
  const args = buildCodexArgs(config, scratchImageName);
  const startedAt = Date.now();

  return new Promise<RunResult>((resolvePromise) => {
    const child = spawn("codex", args, {
      cwd: scratchDirFullPath,
      env: buildChildEnv(process.env),
      shell: useShell,
      // stdout（進捗イベント）は捨てる。stderr だけ失敗時の手掛かりとして拾う
      stdio: ["pipe", "ignore", "pipe"],
      windowsHide: true,
    });

    let stderr: StderrTail = { text: "", truncated: false };
    let settled = false;
    let timedOut = false;

    const finish = (status: ReviewStatus) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolvePromise({ status, elapsedMs: Date.now() - startedAt, stderr });
    };

    const timer = setTimeout(() => {
      timedOut = true;
      if (child.pid !== undefined) {
        killProcessTree(child.pid);
      }
      finish("timeout");
    }, config.timeoutMs);

    child.stderr?.on("data", (chunk: Buffer) => {
      stderr = appendStderrTail(stderr, chunk.toString("utf-8"));
    });

    child.on("error", (error) => {
      stderr = appendStderrTail(stderr, `\n${error.message}`);
      finish("error");
    });

    child.on("close", (code) => {
      if (timedOut) return;
      finish(code === 0 ? "ok" : "error");
    });

    child.stdin?.on("error", () => {
      // codex 側が早期終了して stdin が閉じた場合。close イベントで status を確定させる
    });
    child.stdin?.end(requestText, "utf-8");
  });
}

const isDirectRun = !!process.argv[1] && process.argv[1].endsWith("review.ts");

async function main() {
  let parsed: ParsedArgs;
  try {
    parsed = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    console.error(
      `使用方法: pnpm exec tsx src/codex/review.ts <レビュー依頼文のファイルパス> [--out <出力ファイルパス>] [--guide <添える手順の名前>] [--image <添付する画像のパス>]（--image には --out が必須）`,
    );
    console.error(
      `例: pnpm exec tsx src/codex/review.ts "${DEFAULT_INPUT_PATH}"`,
    );
    process.exit(1);
  }

  const target: ReviewTarget = parsed.imagePath === undefined ? "text" : "image";
  const config = resolveConfig(
    process.env,
    (message) => console.error(message),
    target,
  );
  const subject = target === "image" ? "画像の評価" : "レビュー";
  /** `ok` 以外で終わったときに、呼び出し側へ伝える次の行動 */
  const fallback =
    target === "image"
      ? "評価は行われなかったものとして記録し、次の手順へ進んでください。"
      : "レビュー前の成果物のまま次の手順へ進んでください。";

  /** 手順を添えられたか（`--guide` を指定したときだけ報告する） */
  let guideAttached: boolean | undefined;

  const report = (
    status: ReviewStatus,
    message: string,
    extra: Record<string, unknown> = {},
  ) => {
    console.log(
      JSON.stringify(
        {
          status,
          message,
          ...(config.model ? { model: config.model } : {}),
          ...(config.effort ? { effort: config.effort } : {}),
          ...(guideAttached !== undefined ? { guideAttached } : {}),
          ...extra,
        },
        null,
        2,
      ),
    );
  };

  if (!config.enabled) {
    report(
      "skipped",
      target === "image"
        ? `CODEX_REVIEW_ENABLED か CODEX_IMAGE_REVIEW_ENABLED が false のため、${subject}を実行しませんでした。${fallback}`
        : `CODEX_REVIEW_ENABLED が false のため、${subject}を実行しませんでした。${fallback}`,
    );
    return;
  }

  if (
    target === "image" &&
    !hasTimeForImageReview(process.env, config.timeoutMs, Date.now())
  ) {
    report(
      "skipped",
      `モードの制限時間までの残りが少ないため、${subject}を実行しませんでした。${fallback}`,
    );
    return;
  }

  let inputFullPath: string;
  let outputFullPath: string;
  let image: { sourcePath: string; scratchName: string } | undefined;
  try {
    inputFullPath = resolveInsideProject(parsed.inputPath, "レビュー依頼文のファイル");
    outputFullPath = resolveInsideProject(parsed.outputPath, "出力ファイル");
    if (parsed.imagePath !== undefined) {
      image = {
        scratchName: buildScratchImageName(parsed.imagePath),
        sourcePath: resolveImageFile(parsed.imagePath),
      };
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }

  // 綴葉モードのように1回の実行で2度レビューする場合、前回の結果が残っていると
  // レビューが行われなかった回にそれを読んでしまう。実行のたびに必ず消しておく。
  rmSync(outputFullPath, { force: true });

  let requestText: string;
  try {
    requestText = readFileSync(inputFullPath, "utf-8");
  } catch (error) {
    console.error(
      `レビュー依頼文のファイルを読み込めませんでした: ${parsed.inputPath}`,
      error instanceof Error ? error.message : String(error),
    );
    process.exit(1);
  }

  if (requestText.trim().length === 0) {
    console.error(`レビュー依頼文が空です: ${parsed.inputPath}`);
    process.exit(1);
  }

  if (parsed.guide !== undefined) {
    try {
      requestText = appendGuide(requestText, parsed.guide, readGuide(parsed.guide));
      guideAttached = true;
    } catch (error) {
      // 手順を添えられなくても、ほかの観点のレビューは受けられるため続ける
      guideAttached = false;
      console.error(
        `${parsed.guide} の手順を読み込めなかったため、添えずにレビューします:`,
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  const useShell = process.platform === "win32";
  if (!isCodexAvailable(useShell)) {
    report(
      "unavailable",
      `codex コマンドを実行できませんでした（未導入か PATH 上に無い可能性があります）。${fallback}`,
    );
    return;
  }

  let result: RunResult;
  let hasOutput = false;
  const scratchDirFullPath = mkdtempSync(path.join(os.tmpdir(), SCRATCH_DIR_PREFIX));
  try {
    if (image) {
      copyFileSync(image.sourcePath, path.join(scratchDirFullPath, image.scratchName));
    }
    result = await runCodex(requestText, scratchDirFullPath, config, image?.scratchName);

    const scratchOutputFullPath = path.join(scratchDirFullPath, SCRATCH_OUTPUT_NAME);
    if (
      result.status === "ok" &&
      existsSync(scratchOutputFullPath) &&
      statSync(scratchOutputFullPath).size > 0
    ) {
      mkdirSync(path.dirname(outputFullPath), { recursive: true });
      copyFileSync(scratchOutputFullPath, outputFullPath);
      hasOutput = true;
    }
  } finally {
    removeScratchDir(scratchDirFullPath);
  }

  if (result.status === "timeout") {
    report(
      "timeout",
      `${subject}が ${Math.round(config.timeoutMs / 1000)} 秒以内に終わらなかったため打ち切りました。${fallback}`,
      { elapsedMs: result.elapsedMs },
    );
    return;
  }

  if (result.status === "error") {
    const stderr = formatStderrForReport(result.stderr);
    report(
      "error",
      `codex の実行に失敗しました（再試行はしません）。${fallback}`,
      {
        elapsedMs: result.elapsedMs,
        ...(stderr.length > 0 ? { stderr } : {}),
      },
    );
    return;
  }

  if (!hasOutput) {
    report(
      "error",
      `codex は結果を出力しませんでした。${fallback}`,
      { elapsedMs: result.elapsedMs },
    );
    return;
  }

  report(
    "ok",
    target === "image"
      ? "評価の結果を出力しました。outputPath を Read ツールで読み、画像生成ログへ記録してください（画像は作り直しません）。"
      : "レビュー結果を出力しました。outputPath を Read ツールで読み、妥当な指摘を成果物へ反映してください。",
    { outputPath: parsed.outputPath, elapsedMs: result.elapsedMs },
  );
}

if (isDirectRun) {
  main().catch((error) => {
    // 想定外の例外でも呼び出し側の処理を止めない（status を返して正常終了する）
    console.log(
      JSON.stringify(
        {
          status: "error" satisfies ReviewStatus,
          message:
            "レビュー処理で想定外のエラーが発生しました。レビュー・評価は行われなかったものとして、次の手順へ進んでください。",
          detail: error instanceof Error ? error.message : String(error),
        },
        null,
        2,
      ),
    );
  });
}
