#!/bin/bash
# 対話起動（run_aoi_daily / run_aoi_scribe / run_aoi_weekly）の開始前処理
#
# 使い方: bash prepare_interactive_run.sh <daily|scribe|weekly>
#
# 次の順に確かめ、すべて通ったときだけ標準出力へ2行を出して終了コード 0 で終わる。
#   mode=<標準モードキー>
#   date=<JST の当日（YYYY-MM-DD）>
#
#   1. 対象・中断条件
#      - daily : JST の現在時刻からデイリーモードを判定する（該当する時間帯が無ければ中断）
#      - scribe: 条件なし（scribe 固定）
#      - weekly: 実行時間帯（月曜 00:00-04:59 JST）と、同じ日付の run_logs を確かめる
#                （時間帯外・実行済み・確認の失敗はいずれも中断）
#   2. 作業領域の準備
#      send_daily_line.sh と共有の tmp/.runner.lock を取り、取れたら同じロックの内側で
#      refresh_tmp.sh を走らせる。他の実行が使用中なら掃除せずに中断する。
#
# 終了コードが 0 以外のときは中断であり、理由は標準エラーに出す。掃除より前の段で中断した場合は
# tmp/ に触れていない。掃除そのものに失敗した場合だけは、一部のファイルが消えていることがある。
#
# ロックはこのスクリプトの終了とともに解放される。対話セッションの間ロックを持ち続けるわけでは
# ないため、対話中に同じチェックアウトで send_daily_line.sh が動くと tmp/ が掃除されうる。
# 対話起動は、runner と重ならないチェックアウト・時間帯で行う（README「作業領域（tmp/）の直列化」）。

cd "$(dirname "$0")" || exit 1

KIND=${1:-""}

usage() {
  echo "使用方法: bash prepare_interactive_run.sh <daily|scribe|weekly>" >&2
}

case "$KIND" in
  daily | scribe | weekly) ;;
  *)
    echo "[ERROR] 未対応の起動種別です: ${KIND}" >&2
    usage
    exit 1
    ;;
esac

# 日本時間 (JST) の当日。POSIX TZ 形式の JST-9 を使う（一部環境で Asia/Tokyo が効かないため）
jst_today() {
  TZ='JST-9' date +%Y-%m-%d
}

# 対象日。日次は時間帯の判定より前に取る。night は 23:59 までのため、判定の途中で日付が
# 変わっても時間帯外として中断し、前日の日付のまま進むことはない。結星は判定のあとで取り直す。
TARGET_DATE=$(jst_today)

# ------------------------------------------------------------------
# 1. 対象・中断条件
# ------------------------------------------------------------------
case "$KIND" in
  daily)
    # 判定は src/firebase/runLogModes.ts を正とする。時間帯外ならエラー内容を標準エラーに出して終了 1
    if ! MODE=$(pnpm exec tsx src/firebase/determine_daily_mode.ts); then
      echo "[ERROR] 現在の時刻に該当するデイリーモードが無いため、tmp/ に触れずに中断します。DATE=${TARGET_DATE}" >&2
      exit 1
    fi
    case "$MODE" in
      morning | noon | night) ;;
      *)
        echo "[ERROR] デイリーモードの判定結果が想定外です: ${MODE}。tmp/ に触れずに中断します。" >&2
        exit 1
        ;;
    esac
    ;;
  scribe)
    MODE="scribe"
    ;;
  weekly)
    if ! pnpm exec tsx src/firebase/check_weekly_window.ts >/dev/null; then
      echo "[ERROR] 結星（weekly）は月曜 00:00-04:59（JST）の間だけ起動します。tmp/ に触れずに中断します。DATE=${TARGET_DATE}" >&2
      exit 1
    fi
    MODE="weekly"
    # 時間帯は月曜 00:00 に始まる。日曜の深夜に起動して判定の途中で日付が変わっても、
    # 判定と同じ月曜の日付で run_logs を確かめて出力するよう、判定が通ったあとで取り直す
    TARGET_DATE=$(jst_today)

    HAS_LOG_OUTPUT=$(pnpm exec tsx src/firebase/has_log.ts "$TARGET_DATE" "$MODE")
    HAS_LOG_EXIT=$?
    if [ "$HAS_LOG_EXIT" -ne 0 ]; then
      echo "[ERROR] run_logs の確認に失敗しました (exit: ${HAS_LOG_EXIT})。実行済みかを確かめられないため、tmp/ に触れずに中断します。MODE=${MODE}, DATE=${TARGET_DATE}" >&2
      exit "$HAS_LOG_EXIT"
    fi
    case "$HAS_LOG_OUTPUT" in
      false) ;;
      true)
        echo "[INFO] 同じ日付の ${MODE} は実行済みのため、tmp/ に触れずに中断します。DATE=${TARGET_DATE}" >&2
        exit 1
        ;;
      *)
        echo "[ERROR] run_logs の確認結果が想定外です。実行済みかを確かめられないため、tmp/ に触れずに中断します。MODE=${MODE}, DATE=${TARGET_DATE}" >&2
        exit 1
        ;;
    esac
    ;;
esac

# ------------------------------------------------------------------
# 2. 作業領域の準備（空き確認と掃除を同じロックの内側で行う）
# ------------------------------------------------------------------
mkdir -p tmp || exit 1
LOCK_FILE="tmp/.runner.lock"

if command -v flock >/dev/null 2>&1; then
  exec 9>"$LOCK_FILE" || {
    echo "[ERROR] ロックファイルを開けませんでした: ${LOCK_FILE}" >&2
    exit 1
  }
  if ! flock -n 9; then
    echo "[ERROR] 他の実行（send_daily_line.sh など）が tmp/ を使用中です。作業領域の衝突を避けるため、掃除せずに中断します。MODE=${MODE}, DATE=${TARGET_DATE}" >&2
    exit 1
  fi
else
  echo "[WARN] flock が見つからないため、他の実行が tmp/ を使用中かを確かめられません。同じチェックアウトで send_daily_line.sh などが動いていないことを確かめてから続けてください。MODE=${MODE}" >&2
fi

if ! bash refresh_tmp.sh >&2; then
  echo "[ERROR] tmp/ の掃除に失敗しました。一部のファイルは消えている可能性があります。本体には進まずに中断します。MODE=${MODE}, DATE=${TARGET_DATE}" >&2
  exit 1
fi

printf 'mode=%s\ndate=%s\n' "$MODE" "$TARGET_DATE"
