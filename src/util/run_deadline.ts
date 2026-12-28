/**
 * runner（send_daily_line.sh）が、その試行を打ち切る時刻（epoch 秒）を渡す環境変数。
 * 対話起動では渡されない。
 */
const RUN_DEADLINE_ENV = "AOI_RUN_DEADLINE_EPOCH_SEC";

/**
 * 試行が打ち切られるまでに、`requiredMs` が残っているかを判定する。
 *
 * 送信の前後に時間のかかる処理を行うと、打ち切りでモードがはじめからやり直され、
 * 同じ便りが二重に届きうる。残りが足りないときに、省ける処理を省くために使う。
 * 打ち切り時刻が渡されていない（対話起動）、または読めない値のときは、残っているとする。
 */
export function hasTimeLeft(env: NodeJS.ProcessEnv, requiredMs: number, nowMs: number): boolean {
  const raw = (env[RUN_DEADLINE_ENV] ?? "").trim();
  if (!/^[1-9]\d*$/.test(raw)) return true;
  return Number(raw) * 1000 - nowMs >= requiredMs;
}
