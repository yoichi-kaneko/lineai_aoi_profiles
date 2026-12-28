---
name: send_line_video
description: アップロード済みの動画と、画像、添えるテキストを、LINEに1回のプッシュで送信する。表示順は動画→画像→テキスト。画像はこのスキルの中でCloudinaryにアップロードする。宛先ごとの送信結果をJSONで返し、送信に失敗した宛先の分だけ line_undelivered として Firestore に退避する。環境変数で設定されたアクセストークンと送信先ユーザーID/グループIDを使用。送信先はuser（デフォルト）/group/bothから選択可能。
---

# send_line_video

動画・画像・テキストの3件を、**同一の pushMessage リクエスト**でプッシュ送信するスキルです。結星モードが、天縫の投影の動画を届けるときに使います。

## 概要

- **送信内容**: 動画 → 画像 → テキストの順で `messages` 配列に格納して送信します（[LINE Push Message](https://developers.line.biz/ja/reference/messaging-api/#send-push-message) 仕様）。
- **動画**: 事前に `src/cloudinary/upload_video.ts` でアップロードし、中身を確かめた動画の URL を渡します（[結星の動画生成ガイドライン](../../../assets/weekly_video_guideline.md) セクション2）。音はアップロードのときに外しています。
- **送信先**: `--destination` オプションで指定（デフォルト: `user`）
  - `user` → `LINE_DESTINATION_USER_ID`
  - `group` → `LINE_DESTINATION_GROUP_ID`
  - `both` → 上記2件に順番に送信
- **認証**: [send_line_image](../send_line_image/SKILL.md) と同じ環境変数を使用

## Claudeへの指示

動画に画像とテキストを添えて送るときに使用してください。**動画が無い場合は使わず**、`send_line_image` を使ってください。

### 入力（ARGUMENTS）

- **動画の URL**（必須）: `upload_video.ts` の出力の `videoUrl` と `previewUrl`
- **画像ファイルパス**（必須）: 動画の次に届ける画像の相対パス（例: `tmp/image.png`）
- **テキスト本文**（必須）: 最後に届けるメッセージ
- **送信先**（任意）: `user`（デフォルト）/ `group` / `both`

### 手順

1. **画像のアップロード**: [send_line_image の手順1・2](../send_line_image/SKILL.md) と同じ手順で画像をアップロードし、`originalUrl` と `previewUrl` を取得してください。アップロードは画像1枚につき1回だけです。

2. **テキスト本文の保存**: 本文を、そのまま `tmp/line_message.txt` に保存してください（Write ツールで書き込み。改行はそのまま改行として書き、`\n` への置換はしない）。

3. **LINE送信（動画+画像+テキスト）**: URL を**表示順（動画 → 画像）**に並べて、以下のコマンドを実行してください。

```bash
cd {プロジェクトルートの絶対パス}
pnpm exec tsx src/line/send_video.ts {destination_option} "{動画の videoUrl}" "{動画の previewUrl}" "{画像の originalUrl}" "{画像の previewUrl}" "tmp/line_message.txt"
```

- destination が指定されている場合は `--destination user|group|both` を先頭に追加してください。指定なしの場合はオプション不要です。

4. 宛先ごとの結果を確かめ、その結果のとおりに報告してください。出力の形式・読み方とやり直しの条件は、[send_line_text の「送信結果の読み方」](../send_line_text/SKILL.md#送信結果の読み方) と同じです。手順3をやり直すときも、アップロードは行わず、得た URL をそのまま使います。

5. **`httpStatus` が `400` の `failed` の場合**: LINE がメッセージの内容を受け付けておらず、画像とテキストも届いていません。その宛先だけに、動画を外して画像とテキストを**1回だけ**送ってください。本文に、動画を見てもらえる前提の表現があれば、先にその部分を直して `tmp/line_message.txt` へ保存し直します。送信には [send_line_image の手順4](../send_line_image/SKILL.md) のコマンドを使い、手順1で得た URL を渡します。この場合は、動画を外して送った結果を、その宛先の送信結果とします。

**このスキルのあとに `send_line_image` や `send_line_text` を別途呼び出さないでください**（手順5の場合を除く）。画像とテキストは本スキルに含めて送ります。

## 送信の前で止まった場合（未試行）

手順1・2で止まった場合の扱いは、[send_line_image の「送信の前で止まった場合（未試行）」](../send_line_image/SKILL.md) と同じです。

## 送信失敗時（Firestore 退避）

最後まで `failed` だった宛先について、**[LINE 送信失敗時の Firestore 退避](../../docs/line_send_fallback.md)** に従い **`put_firestore_doc`** で `type: line_undelivered` を保存してください。添えるテキストは最後に送ろうとした本文と同一とし、手順3の結果で退避するときは `[media:video]`、手順5の結果で退避するときは `[media:image]` を使用します。退避するのは `failed` の宛先の分だけです。
