# LINE 送信失敗時の Firestore 退避

`send_line_text` / `send_line_image` / `send_line_video` / `send_line_audio` の送信が失敗したとき、**本来 LINE に届けるはずだった内容**を Firestore の `notes` に退避する手順です。

## いつ実行するか

[aoi_constraints.md の「送信結果の判定」](../rules/aoi_constraints.md) で**失敗**と判定した宛先について、やり直しが許される場合はやり直した後も失敗したときに、**その宛先の分だけ**本手順を実行してください。CLI が出力する宛先ごとの結果（`status` が `failed`）で判断します。読み方は各 Skill の SKILL.md に従います。

次の場合は退避しません。

- **結果不明**（`status` が `unknown`、時間切れ、出力を確かめられない）: 実際には届いている可能性があるため
- **未試行**（`status` が `not_attempted`、アップロードの失敗など送信の前で止まった）: 送信していないため。どう続けるかは呼び出し元のモードの手順に従う
- **SNS への投稿の失敗**: `line_undelivered` は LINE の未達だけを扱う

**`from_aoi` やモード末尾の `put_firestore_doc`（`off_mountain` / `up_mountain` 等）とは別物**です。引き継ぎ要約用の記録と混同しないでください。

## 使用する type

[src/firebase/noteTypes.ts](../../src/firebase/noteTypes.ts) の **`line_undelivered`**（`NOTE_TYPE.LINE_UNDELIVERED`）を type 引数に指定してください。

## 本文の粒度

- **テキスト**: LINE に送る予定だった本文と**同一**（改行はそのまま。`put_firestore_doc` の作法どおり一時ファイル経由で渡す）
- **画像+テキスト**: 添えるテキストは同一。Cloudinary の `originalUrl` / `previewUrl` も `description` に含める（アップロード済みの場合）
- **動画+画像+テキスト**: 添えるテキストは同一。動画の `videoUrl` / `videoPreviewUrl` と、画像の `originalUrl` / `previewUrl` も `description` に含める
- **音声+テキスト**: 添えるテキストは同一。Cloudinary の `url` と `duration` も `description` に含める（アップロード済みの場合）

## description の書式

1行目から次のメタデータ行を付け、その直後に空行を挟んで本文またはメディア情報を書きます。

```text
[destination:user]
[media:text]

（ここから LINE 送信予定の本文）
```

| `[media:…]` | 用途 | メディア行の例（メタデータ直後） |
|-------------|------|----------------------------------|
| `text` | テキストのみ | （本文のみ） |
| `image` | 画像+テキスト | `originalUrl=…` / `previewUrl=…` の行のあと、空行、本文 |
| `video` | 動画+画像+テキスト | `videoUrl=…` / `videoPreviewUrl=…` / `originalUrl=…` / `previewUrl=…` の行のあと、空行、本文 |
| `audio` | 音声+テキスト | `url=…` / `duration=…` の行のあと、空行、本文 |

`[destination:…]` は **`user` / `group` のいずれか**（実際に送ろうとした宛先と一致させる）。

## 送信先 `both` の場合

`--destination both` では、宛先ごとに結果が分かれることがあります（`user` は成功し `group` だけ失敗した、など）。**失敗した宛先の分だけ**退避し、成功・結果不明の宛先は退避しないでください。両方が失敗した場合は宛先ごとに 1 件ずつ（計 2 件）とし、各 `description` の `[destination:…]` を `user` / `group` に分け、**本文・メディア URL は同一**とします。

## put_firestore_doc の実行例

`put_firestore_doc` スキルと同様、本文（メタデータ行＋メディア情報＋本文）を **`tmp/firestore_doc.txt` に Write ツールで保存**してから、`--description-file` で渡します。改行はそのまま改行として書けばよく、`\n` への置換は不要です。

```text
[destination:user]
[media:text]

1行目
2行目
```

```bash
cd {プロジェクトルートの絶対パス}
pnpm exec tsx src/firebase/put_doc.ts "{YYYY-MM-DD}" "line_undelivered" --description-file tmp/firestore_doc.txt
```

`both` で宛先ごとに 2 件退避する場合は、宛先ごとに `tmp/firestore_doc.txt` を上書きしてから 1 件ずつ実行してください。

## 報告

退避が完了したら、どの宛先への LINE 送信に失敗したかと、Firestore に `line_undelivered` として保存した旨を報告してください。可能ならエラー概要（HTTP ステータス等）も簡潔に添えてください。
