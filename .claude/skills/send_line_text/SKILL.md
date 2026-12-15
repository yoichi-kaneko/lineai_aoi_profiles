---
name: send_line_text
description: LINEにテキストメッセージのみを単独で送信する。画像や音声に添える本文は send_line_image / send_line_audio を使う。宛先ごとの送信結果をJSONで返し、送信に失敗した宛先の分だけ line_undelivered として Firestore に退避する。環境変数で設定されたアクセストークンと送信先ユーザーID/グループIDを使用し、プッシュ通知で送る。送信先はuser（デフォルト）/group/bothから選択可能。
---

# send_line_text

環境変数で指定された LINE アクセストークンと送信先ID を使って、**テキストのみ**をプッシュ送信するスタンドアロン CLI スクリプトです。

画像や音声と一緒に送るテキストは **`send_line_image` / `send_line_audio`** を使用してください（同一リクエストでメディア→テキストの順に送信され、リクエスト件数を節約できます）。

## 概要

- **SDK**: `@line/bot-sdk` の `MessagingApiClient.pushMessage` を使用
- **送信先**: `--destination` オプションで指定（デフォルト: `user`）
  - `user` → `LINE_DESTINATION_USER_ID`
  - `group` → `LINE_DESTINATION_GROUP_ID`
  - `both` → 上記2件に順番に送信
- **認証**: 環境変数 `LINE_ACCESS_TOKEN` を使用

## 事前準備

依存パッケージはルートディレクトリで一元管理しています。
初回のみ、プロジェクトルートで以下を実行してください。

```bash
cd {プロジェクトルートの絶対パス}
pnpm install
```

プロジェクトルートの `.env` に以下の環境変数が必要です。

```
LINE_ACCESS_TOKEN="your_access_token"
LINE_DESTINATION_USER_ID="your_user_id"
LINE_DESTINATION_GROUP_ID="your_group_id"   # group / both を使う場合に必要
```

## メッセージの受け渡し方法（ファイル経由）

メッセージ本文は**コマンド引数で直接渡さず**、一時ファイル `tmp/line_message.txt` に保存し、そのパスを引数で渡します。スクリプトはファイルを読み込んで本文として送信します。これにより、改行を含むメッセージでもシェルのエスケープ事故（`\n` が崩れる等）が起きません。

> **改行の扱い**: ファイルに書いた内容（実際の改行を含む）が**そのまま**送信されます。`\n` への置換やクォート処理は不要です。

## 実行方法

1. 送信したい本文を `tmp/line_message.txt` に保存する（Write ツールで本文をそのまま書き込む。改行はそのまま改行として書いてよい）。
2. ファイルパスを引数に渡してスクリプトを実行する。

```bash
cd {プロジェクトルートの絶対パス}
pnpm exec tsx src/line/send_text.ts [--destination user|group|both] "tmp/line_message.txt"
```

例:

```bash
# ユーザーに送信（デフォルト）
pnpm exec tsx src/line/send_text.ts "tmp/line_message.txt"

# グループに送信
pnpm exec tsx src/line/send_text.ts --destination group "tmp/line_message.txt"

# ユーザーとグループ両方に送信
pnpm exec tsx src/line/send_text.ts --destination both "tmp/line_message.txt"
```

## Claudeへの指示

1. ARGUMENTS として渡された message を、そのまま `tmp/line_message.txt` に保存してください（改行はそのまま改行として書き込み、`\n` への置換はしない）。
2. 以下のコマンドを実行してください。

```bash
cd {プロジェクトルートの絶対パス}
pnpm exec tsx src/line/send_text.ts {destination_option} "tmp/line_message.txt"
```

- destination が指定されている場合は `--destination user|group|both` をファイルパスの前に追加してください。指定なしの場合はオプション不要です。
- `both` は宛先ごとに結果が分かれることがあります。宛先ごとに本文を変える場合は、`user` / `group` を1回ずつ呼び出してください。

実行後は、下の「送信結果の読み方」に従って宛先ごとの結果を確かめ、その結果のとおりに報告してください。

## 送信結果の読み方

CLI は、送信を試みた場合も送信の前で止まった場合も、宛先ごとの結果を1行の JSON で標準出力へ書きます。すべての宛先へ送信できたときだけ終了コード0で終わります。判定の区分は [aoi_constraints.md の「送信結果の判定」](../../rules/aoi_constraints.md) を正とします。

```json
{"results":[{"destination":"user","stage":"push","status":"sent"},{"destination":"group","stage":"push","status":"failed","httpStatus":429,"retryable":true}]}
```

| `status` | 区分 | 次に行うこと |
|---|---|---|
| `sent` | 成功 | この宛先へは再送しない |
| `failed` | 失敗（LINE の 4xx 応答、または接続できなかった） | `retryable` が `true` のときだけ、`--destination` に**その宛先だけ**を指定して1回やり直す。最後まで `failed` なら、下の「送信失敗時」に従って退避する |
| `unknown` | 結果不明（LINE の 5xx 応答、接続した後に切れた など） | 再送も退避もしない |
| `not_attempted` | 未試行（本文ファイルの読み込みや環境変数の不備で、送信の前に止まった。原因は標準エラーに出る） | 本文の保存漏れのように直せる原因なら、直して1回だけ実行し直す。直せなければ退避せず、呼び出し元のモードの手順に従う |

- 時間切れでバックグラウンドへ回った場合は、完了を確かめてから JSON を読んでください。JSON を確かめられないまま終える場合は、すべての宛先を**結果不明**として扱います。
- 引数の不足や `--destination` の値の誤りでは、JSON を出さずに終了コード1で終わります。送信は行われていないため、引数を直して実行し直してください。
- 標準エラーには、成功しなかった宛先ごとに区分と HTTP ステータスなどの要約が出ます。送信先の ID や本文は出しません。

## 送信失敗時（Firestore 退避）

「送信結果の読み方」で最後まで `failed` だった宛先について、**[LINE 送信失敗時の Firestore 退避](../../docs/line_send_fallback.md)** に従い、**`put_firestore_doc` スキル**で `type: line_undelivered` を指定して保存してください。

- 本文は LINE に送る予定だったテキストと**同一**
- `[media:text]`、`[destination:…]` の書式は退避ドキュメントを参照
- 退避するのは `failed` の宛先の分だけ（`both` で片方だけ失敗した場合は、その宛先の1件だけ）
- **`from_aoi` には保存しない**（引き継ぎ要約用の type とは別）
