---
name: send_line_image
description: 画像をCloudinaryにアップロードし、そのURLと添えるテキストを使ってLINEに画像＋テキストを1回のプッシュで送信する。表示順は画像→テキスト。宛先ごとの送信結果をJSONで返し、送信に失敗した宛先の分だけ line_undelivered として Firestore に退避する。環境変数で設定されたアクセストークンと送信先ユーザーID/グループIDを使用。送信先はuser（デフォルト）/group/bothから選択可能。
---

# send_line_image

画像をCloudinaryにアップロードして公開URLを取得し、画像メッセージとテキストメッセージを**同一の pushMessage リクエスト**（最大5件のうち2件）でプッシュ送信するスキルです。

## 概要

- **送信内容**: 画像 → テキストの順で `messages` 配列に格納して送信します（[LINE Push Message](https://developers.line.biz/ja/reference/messaging-api/#send-push-message) 仕様）。
- **プレビューサイズ**: 長辺が512pxを超える場合は縦横比を維持して512pxにリサイズしたURLを生成。512px以下の場合はオリジナルサイズ。
- **送信先**: `--destination` オプションで指定（デフォルト: `user`）
  - `user` → `LINE_DESTINATION_USER_ID`
  - `group` → `LINE_DESTINATION_GROUP_ID`
  - `both` → 上記2件に順番に送信（宛先ごとに画像+テキストを1リクエストずつ）
- **認証 (LINE)**: 環境変数 `LINE_ACCESS_TOKEN` を使用
- **認証 (Cloudinary)**: 環境変数 `CLOUDINARY_CLOUD_NAME` / `CLOUDINARY_API_KEY` / `CLOUDINARY_API_SECRET` を使用

## 事前準備

依存パッケージはルートディレクトリで一元管理しています。
初回のみ、プロジェクトルートで以下を実行してください。

```bash
cd {プロジェクトルートの絶対パス}
pnpm install
```

プロジェクトルートの `.env` に以下の環境変数が必要です。

```
CLOUDINARY_CLOUD_NAME="your_cloud_name"
CLOUDINARY_API_KEY="your_api_key"
CLOUDINARY_API_SECRET="your_api_secret"
LINE_ACCESS_TOKEN="your_access_token"
LINE_DESTINATION_USER_ID="your_user_id"
LINE_DESTINATION_GROUP_ID="your_group_id"   # group / both を使う場合に必要
```

## Claudeへの指示

画像と添えるテキストをLINEに送信する依頼があったとき、このスキルを使用してください。**画像だけを送る場合は使わず**、必ず添えるテキスト本文も用意してから実行してください。

### 入力（ARGUMENTS）

- **画像ファイルパス**（必須）: 送信する画像の相対パス（例: `tmp/image.png`）
- **テキスト本文**（必須）: 画像の直後に届けるメッセージ
- **送信先**（任意）: `user`（デフォルト）/ `group` / `both`
- **アップロード済みのURL**（任意）: 同じ画像をこの実行の中ですでにアップロードしている場合の `originalUrl` / `previewUrl`

### 手順

**アップロードは画像1枚につき1回だけ行います。** 同じ画像を、宛先ごとに本文を変えて複数回送る場合（帰灯モードの家族グループ宛とユーザー宛など）は、最初の送信でだけ手順1・2を行ってください。2回目以降の送信では手順1・2を行わず、最初のアップロードで得た `originalUrl` / `previewUrl` を使って手順3から実行します。

1. **アップロード**: 以下のコマンドを実行して画像をCloudinaryにアップロードしてください。

```bash
cd {プロジェクトルートの絶対パス}
pnpm exec tsx src/cloudinary/upload_image.ts "{画像ファイルパス}"
```

- 出力は `originalUrl` と `previewUrl` を含む**1行のJSON**です。`tail` / `head` / `grep` などで出力を絞らず、上記のコマンドをそのまま実行してください。
- このコマンドは**実行するたびに Cloudinary へ新しい画像として登録されます**。成功したアップロードを再実行しないでください（出力を読み直すための再実行も含みます）。

2. 出力JSONから `originalUrl` と `previewUrl` を取得してください。

3. **テキスト本文の保存**: 添えるテキスト本文を、そのまま `tmp/line_message.txt` に保存してください（Write ツールで書き込み。改行はそのまま改行として書き、`\n` への置換はしない）。

4. **LINE送信（画像+テキスト）**: 取得したURLと本文ファイルのパスを使って以下のコマンドを実行してください。

```bash
cd {プロジェクトルートの絶対パス}
pnpm exec tsx src/line/send_image.ts {destination_option} "{originalUrl}" "{previewUrl}" "tmp/line_message.txt"
```

- テキスト本文は引数で直接渡さず、`tmp/line_message.txt` 経由で受け渡します。スクリプトがファイルを読み込み、**書いた内容（実際の改行を含む）をそのまま**送信します。`\n` への置換やクォート処理は不要です。
- destination が指定されている場合は `--destination user|group|both` を先頭に追加してください。指定なしの場合はオプション不要です。

5. 宛先ごとの結果を確かめ、その結果のとおりに報告してください。出力の形式・読み方とやり直しの条件は、[send_line_text の「送信結果の読み方」](../send_line_text/SKILL.md#送信結果の読み方) と同じです。手順4をやり直すときも、手順1・2（アップロード）は行わず、得た `originalUrl` / `previewUrl` をそのまま使います。

**画像送信のあとに `send_line_text` を別途呼び出さないでください。** テキストは本スキルに含めて送ります。

## 送信の前で止まった場合（未試行）

手順1〜3で止まった場合、LINE への送信は**未試行**です。`line_undelivered` へは退避しません。

- **アップロード（手順1）が失敗した場合**: 出力に `originalUrl` が無く、エラーで終わったときは、1回だけやり直して構いません。時間切れでバックグラウンドへ回った場合は、まず完了を確かめ、JSON が得られればそれを使ってください（実行し直さない）。それでも URL を得られない場合は、画像を送れないものとして、呼び出し元のモードの手順に従ってください。
- **本文の保存（手順3）が失敗した場合**: 保存をやり直してから手順4へ進みます。

## 送信失敗時（Firestore 退避）

手順4の LINE 送信で最後まで `failed` だった宛先について、**`originalUrl` / `previewUrl` を含め**、**[LINE 送信失敗時の Firestore 退避](../../docs/line_send_fallback.md)** に従い **`put_firestore_doc`** で `type: line_undelivered` を保存してください。添えるテキストは送信予定と同一、`[media:image]` を使用。退避するのは `failed` の宛先の分だけです。
