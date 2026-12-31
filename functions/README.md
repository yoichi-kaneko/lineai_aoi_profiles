# functions

このディレクトリには Google Cloud Functions 用のコードが格納されています。

## テスト

`functions/` は独立ワークスペースとして `functions/test/` に Vitest を持ちます。
ルート `test/` とは分離し、CommonJS 出力や Functions 固有の依存関係をここで閉じます。

```bash
cd functions
pnpm test        # functions のみ
pnpm test:watch  # ウォッチ実行

# ルートから全体実行
cd ..
pnpm test:all
```

### 現在のカバー範囲

- 直接テスト:
  - `src/receiveLineMessage/parseRating.ts`
  - `src/receiveLineMessage/parseImageFeedback.ts`
  - `src/firebase/noteTypes.ts`
  - `src/receiveLineMessage/routing.ts`
  - `src/receiveLineMessage/handler.ts`
  - `src/receiveCheckinMessage/handler.ts`
  - `src/receiveMuseMessage/handler.ts`
  - `src/lib/bearerToken.ts`
  - `src/lib/execEc2Command.ts`
  - `src/lib/jstDate.ts`
  - `src/lib/lineImageStore.ts`
  - `src/lib/lineWebhook.ts`
- 間接カバー:
  - `src/receiveLineMessage/index.ts` / `src/receiveCheckinMessage/index.ts` / `src/receiveMuseMessage/index.ts` は handler 登録のみのため、各 `handler.ts` のテストで間接カバーする
  - `src/index.ts` は各関数の `index.ts` の import のみのため、個別テストは持たない

方針:

- 実 Firestore / LINE / AWS / Cloudinary には接続せず、モックで分岐と保存内容を検証する
- group/room の無視、署名検証、ユーザー制限、フィードバック隔離、EC2 トリガー抑止/発火、受け取った画像の保存に失敗しても記録と応答が続くことを自動テストで担保する
- `receiveCheckinMessage` では、地写のチャネルシークレットでの署名検証、3種のメッセージの保存内容、それ以外のイベントを例外にせず読み飛ばすこと、ログに本文・座標・住所を出さないことを担保する
- `receiveMuseMessage` では、トークンの照合、入力の検証、同じ枠の2通目を断ること、ログに本文を出さないことと、Muse 向けの手順書（[../muse/instructions.md](../muse/instructions.md)）の例が受け付けられることを担保する
- 署名検証や Functions Framework 登録の薄い部分は、依存注入可能な `createReceiveLineMessageHandler()` / `createReceiveCheckinMessageHandler()` / `createReceiveMuseMessageHandler()` を中心に検証する

## 関数一覧

LINE の Webhook を受ける関数は、LINE 公式アカウント（チャネル）ごとに分け、各関数がそれぞれのチャネルシークレットで署名を検証します。署名の検証と送信者の確認は `src/lib/lineWebhook.ts` に共通化しています。`receiveMuseMessage` は LINE を使わず、Bearer トークンで認証します。

| 関数 | 受ける相手 | 保存先 |
|---|---|---|
| `receiveLineMessage` | 碧衣 | `notes`（フィードバックは `image_feedback`） |
| `receiveCheckinMessage` | チェックイン用（地写） | `checkin_logs` |
| `receiveMuseMessage` | 外部の AI エージェント「Muse」 | `muse_messages` |

### `receiveLineMessage`

LINE Webhook からのリクエストを受け取る HTTP 関数。

- LINE の署名検証（`x-line-signature`）を行い、不正なリクエストを弾く
- テキスト・画像メッセージを Firestore の `notes` に保存する（`type` は [../src/firebase/noteTypes.ts](../src/firebase/noteTypes.ts) の `LINE_TEXT` / `LINE_IMAGE` と同値）。ただしフィードバックのキーワードで始まるテキストは専用コレクションへ振り分ける（後述）
- 画像メッセージは、`notes` へ記録した後に Cloudinary へ非公開で保存する（後述）
- 未対応のメッセージタイプはエラーをスローする
- テキストメッセージの内容が特定のキーワードで始まる場合、Firestore への保存後に EC2 コマンドを実行する（後述）
- 応答対象の特定が必要なモード（`talk`）では、保存したドキュメントの ID とイベント由来の JST 投稿日をコマンドへ渡す。ID が取得できない場合・保存に失敗した場合は起動しない
- `notes` の `date` は投稿日（JST の暦日）を UTC 00:00 で表し、`createdAt` は登録した時刻を持つ（`src/lib/jstDate.ts`）。碧衣側の CLI（`put_firestore_doc` / `run_logs` の記録）も同じ表現で書き込み、取得側は JST の1日分の範囲で読む（[../src/firebase/calendarDate.ts](../src/firebase/calendarDate.ts)）。日をまたいで起動した響の対象日も、実行日ではなく投稿日である

#### フィードバックの振り分け

以下のキーワードに前方一致するテキストメッセージは、碧衣の生成物へのフィードバックとして `notes` ではなく専用コレクションへ保存します。**`line_text` としては保存せず、EC2 コマンドのトリガーも発火しません**（日々のモードがフィードバック文を「ユーザーの言葉」として誤取込するのを防ぐため）。

| キーワード | 保存先コレクション | 内容 |
|---|---|---|
| `評価`, `傾向` | `image_feedback` | 画像生成へのフィードバック（[スキーマ・パース仕様](../.claude/docs/image_feedback_schema.md)） |

パースの実体は `src/receiveLineMessage/parseImageFeedback.ts` です（日付・スコアの抽出は `parseRating.ts` を共用）。

#### EC2 コマンドのトリガー

`src/receiveLineMessage/routing.ts` の `TRIGGER_MODE_MAP` に定義されたキーワードへ前方一致するテキストメッセージ（フィードバックの振り分けに該当しなかったもの）を受信すると、AWS SSM 経由で EC2 インスタンス上のコマンドを実行します。

現在のトリガーキーワードとモード:

| キーワード | モード |
|---|---|
| `下山`, `無事下山` | `off_mountain`（帰灯） |
| `登山開始` | `up_mountain`（門灯） |
| `山小屋` | `stay_mountain`（継灯） |
| `碧衣` | `talk`（響） |

実行されるコマンドの内容は環境変数 `EC2_COMMAND_TEMPLATE`（`.env.yaml`）で設定します。テンプレート中の次のプレースホルダが置換されます。

| プレースホルダ | 置換される値 |
|---|---|
| `{MODE}` | 上表のモード名 |
| `{TARGET_DOC_ID}` | 応答対象として保存した `notes` ドキュメントの ID（`talk` のみ。他モードでは空文字） |
| `{POSTED_DATE}` | LINE イベントの timestamp を基準にした JST の暦日 `YYYY-MM-DD`（`talk` のみ。他モードでは空文字） |

#### 響（`talk`）の起動情報と配備順

`talk` は「どの呼びかけへの応答か」を渡さないと成立しないため、次の検証を行います（`src/lib/execEc2Command.ts` の `buildEc2Command`）。

- `mode` は `^[a-z][a-z0-9_]*$`、ドキュメント ID は `^[A-Za-z0-9_-]{1,128}$`、投稿日は `^\d{4}-\d{2}-\d{2}$` に一致する場合のみ埋め込みます。LINE の本文はコマンドへ渡さず、ログにも出しません。
- **`EC2_COMMAND_TEMPLATE` に `{TARGET_DOC_ID}` と `{POSTED_DATE}` が含まれていない場合、`talk` の起動は失敗します**（ID と投稿日を落としたまま起動しないため）。

そのため配備は次の順で行ってください。片側だけを更新しても、ID・投稿日が黙って失われることはありません。

1. **EC2 側**: 新しい引数を受け取る `send_daily_line.sh` を配備する（`send_daily_line.sh talk <対象ドキュメントID> <投稿日>`）。旧来のモードは引数なしで従来どおり動きます。
2. **`.env.yaml`**: `EC2_COMMAND_TEMPLATE` に `{TARGET_DOC_ID}` と `{POSTED_DATE}` を追加する。既存モードではこの2つが空文字に置換されるため、追加しても従来の起動は変わりません。
3. **Functions**: `receiveLineMessage` をデプロイする。

順序を入れ替えて Functions を先に配備した場合、`talk` の起動は例外となり（ログに `EC2_COMMAND_TEMPLATE must contain ...`）、呼びかけへの応答は行われません。既存モードの起動には影響しません。

#### 受け取った画像の保存（Cloudinary）

LINE 側のコンテンツは一定期間で削除され、`line_image` に残るのはメッセージ ID だけです。そのため、受け取った画像を受信時に Cloudinary へ非公開で保存します（実体は `src/lib/lineImageStore.ts`）。

1. `notes` へ `line_image` を記録する（従来どおり）
2. LINE から画像を取得し（`LINE_ACCESS_TOKEN`）、Cloudinary へ配信タイプ `authenticated` でアップロードする

- **配信タイプ**: `authenticated` は、原本も加工版も署名付き URL でしか取得できません。`private` は加工版が既定で公開のままで、それを塞ぐ Strict Transformations はアカウント全体の設定のため、碧衣の送信画像のプレビュー URL（署名なしの縮小 URL）まで止まります。
- **public_id**: `line_aoi_<メッセージID>`。碧衣側の `download_line_image`（[../src/line/download_image.ts](../src/line/download_image.ts)）が同じ規則で組み立てて取得するため、Firestore には保存先を記録しません。接頭辞を変える場合は両方をそろえてください（ルートの `test/line/download_image.test.ts` が一致を検査します）。
- **保存フォルダ**: `.env.yaml` の `CLOUDINARY_RECEIVED_IMAGE_ASSET_FOLDER`。送信画像のフォルダ（ルート `.env` の `CLOUDINARY_IMAGE_ASSET_FOLDER`）とは分けてください。未設定の場合は、フォルダを指定せずに保存します。
- **順序**: 記録を先に残すのは、写真の直後の呼びかけで起動した響モードが、記録を見つけられるようにするためです。アップロードは LINE へ 200 を返す前に済ませます（Cloud Functions では、応答後の処理が最後まで動く保証が無いため）。
- **失敗時**: 取得・アップロードに失敗しても、ログに出すだけで処理を続け、200 を返します。記録は残っているため、碧衣は LINE からの取得に回ります。ログには例外の名前・メッセージ・HTTP ステータスだけを出し、画像の URL やトークンは出しません。
- **設定が無いとき**: `LINE_ACCESS_TOKEN` や Cloudinary の設定が無い場合は、不足している変数名を警告して、保存だけを飛ばします。シークレットの登録とデプロイの順番に関係なく、従来の記録は続きます。

### `receiveCheckinMessage`

チェックイン用の LINE 公式アカウント（碧衣の世界観の上では観測ドローン「地写」）の Webhook を受け、外出先から送った位置情報・写真・テキストを Firestore の `checkin_logs` へ保存する HTTP 関数。保存した記録は、碧衣側の `get_checkins` スキル（[../src/checkin/get_checkins.ts](../src/checkin/get_checkins.ts)）が位置情報ごとにまとめて読み出す。

- 署名の検証は、地写のチャネルシークレット（`CHECKIN_LINE_CHANNEL_SECRET`）で行う
- 送信者は `LINE_USER_ID` だけを受け付け、それ以外のメッセージは 403 を返す。グループ・複数人トークは無視する（`receiveLineMessage` と同じ）
- 保存するのは、位置情報・テキスト・画像の3種のみ。それ以外のメッセージ（スタンプ・動画など）や、メッセージ以外のイベント（友だち追加の follow など）は、例外にせず読み飛ばして 200 を返す。地写では友だち追加の時点で follow イベントが届くため
- 碧衣への言葉（`line_text`）としては扱わない。トリガー語の判定・EC2 の起動・フィードバックの振り分けは行わない
- 受信の確認は返さない。地写からメッセージを送ることは一切ない
- ログには種別と件数だけを出し、本文・座標・住所は出さない
- 画像は `checkin_logs` へ記録した後に、`receiveLineMessage` と同じ処理で Cloudinary へ非公開で保存する。public_id は `line_checkin_<メッセージID>`（`src/lib/lineImageStore.ts` の `LINE_IMAGE_PUBLIC_ID_PREFIX.checkin`）で、碧衣側の `download_line_image` が `--channel checkin` の指定で同じ規則で組み立てて取得する（接頭辞の一致はルートの `test/line/download_image.test.ts` が検査する）。失敗時・設定が無いときの扱いも同じで、アクセストークンには `CHECKIN_LINE_ACCESS_TOKEN` を使う

#### `checkin_logs` の形

1メッセージを1ドキュメントとして保存します。`notes` / `image_logs` と同じ形を踏襲し、`get_firestore_docs --collection checkin_logs` でそのまま読めます。`notes` に混ぜないのは、日次の各モードが `notes` を日付範囲で全件読むため、チェックインの多い日に各モードの入力が膨らむのを避けるためです。

| フィールド | 型 | 内容 |
|---|---|---|
| `date` | Timestamp | 送った日（JST の日付。`notes` と同じく UTC 0時で表す） |
| `postedAt` | Timestamp | イベントの時刻（ミリ秒まで）。位置情報との紐づけと時刻判定の基準 |
| `type` | string | `location` / `text` / `image`（このコレクションの中だけの区別。`notes` の `NOTE_TYPE` とは別系統） |
| `description` | string | 種別ごとの中身を入れた JSON 文字列（下記） |
| `createdAt` | Timestamp | 登録した日時 |

```jsonc
// location（title / address は付いていなければ省略）
{"message_id":"…","latitude":35.62,"longitude":139.72,"title":"…","address":"…"}
// text（quoted_message_id は引用返信したときだけ）
{"message_id":"…","text":"…","quoted_message_id":"…"}
// image（image_set は複数枚をまとめて送ったときだけ。index / total は LINE が付けたときだけ）
{"message_id":"…","image_set":{"id":"…","index":1,"total":3}}
```

- 座標が欠けている・範囲外の位置情報、本文の無いテキスト、外部の URL を指す画像は保存しない
- 位置情報と写真・テキストは別々の Webhook で届くため、受信時には紐づけない。紐づけは読み出す側（`get_checkins`）で `postedAt` の順に並べて行う。そのための材料（ミリ秒までの時刻、メッセージ ID、引用元のメッセージ ID、`image_set`）を漏れなく残す
- 画像の Cloudinary 上の名前はメッセージ ID から決まるため、保存先を `description` に持たない

#### LINE 側の設定

- 地写のチャネルは、碧衣と同じプロバイダーで作る。LINE のユーザー ID はプロバイダーごとに異なるため、同じプロバイダーなら `LINE_USER_ID` に碧衣と同じ値を使える（プロバイダーは作成後に変えられない）
- Messaging API を有効にし、Webhook URL に `receiveCheckinMessage` の URL を設定して、Webhook の利用をオンにする
- 応答メッセージ・あいさつメッセージをオフにする
- グループ・複数人トークへの参加を許可しない
- Webhook の再送は、既定の「無効」のままにする（有効にすると、同じメッセージが二重に保存されることがあるため）

### `receiveMuseMessage`

外部のパーソナル AI エージェント「Muse」が集めた情報を受け、Firestore の `muse_messages` へ保存する HTTP 関数。連携の全体像と準備の手順は [../muse/README.md](../muse/README.md) を参照。

- `Authorization: Bearer <トークン>` を `MUSE_API_TOKEN` と照合し、一致しなければ本文を見ずに 401 を返す
- 碧衣への言葉としては扱わない。`notes` には保存せず、EC2 も起動しない。碧衣は次の定期報告のときに参考として読む（[../.claude/docs/muse_message_guide.md](../.claude/docs/muse_message_guide.md)）
- 1日2回の上限は、日付（受信した時刻の JST の暦日）と枠から決まるドキュメント ID（例: `2027-01-15_morning`）と `create()` で守る。同じ枠の2通目は 409 を返し、1通目を上書きしない。そのため、タイムアウトの後に同じ内容を送り直しても、同じ日（JST）のうちに届けば二重には保存されない。日付をまたいで届いたものは次の日の枠に入るため、手順書では日付が変わった後の送り直しを止めている
- 枠は受信時刻で判定せず、本文の `slot` に従う。Muse のタスクは、予定より数分早く始まることがあるため
- ログには枠・件数と、拒んだ理由だけを出し、本文とトークンは出さない。認証の失敗は、ヘッダーが無いか Bearer の形式でない（`missing`）のか、値が違う（`mismatch`）のかを区別して残す

#### 受け付ける本文

項目の意味と例は [../muse/instructions.md](../muse/instructions.md) の「送る形式」にある。受け側では次のとおり検証し、1つでも外れれば全体を 400 で断る。

| 項目 | 検証 |
|---|---|
| `slot` | `morning` / `evening` |
| `items` | 最大3件の配列。空でもよい（伝えることが無い日も、タスクが動いたことを残すため） |
| `items[].category` | `transport` / `reservation` / `deadline` / `other` |
| `items[].source` | `calendar` / `gmail` / `web` / `other` |
| `items[].source_name` | 任意。60字以内。付ける場合、空の文字列や空白だけの値は不可 |
| `items[].text` | 300字以内。空の文字列や空白だけの値は不可。手順書では200字以内と伝え、わずかな超過で1回分を失わないよう余裕を持たせる |
| `items[].checked_at` / `source_updated_at` | 時差の付いた ISO 8601（後者は任意）。2月30日のような、暦に無い日付は不可。JST の表記にそろえて保存する |
| `dry_run` | 任意の真偽値。`true` なら検証だけを行い、保存しない。接続の確認に使い、その日の枠を使わない |

- 決めた項目以外は、エラーにせず捨てる
- 文字列の改行と制御文字は空白に置き換える。見出しや箇条書きを装った文面が、碧衣の読む記録の中で浮き上がらないようにするため

#### `muse_messages` の形

1通を1ドキュメントとして保存します。ほかのコレクションと同じ形のため、`get_firestore_docs --collection muse_messages` でそのまま読めます。`notes` に混ぜないのは、暁・望・小夜が `notes` を種別で絞らずに読むため、意図しないモードにも流れるのを避けるためです。

| フィールド | 型 | 内容 |
|---|---|---|
| `date` | Timestamp | 受信した日（JST の日付。`notes` と同じく UTC 0時で表す） |
| `type` | string | 枠（`morning` / `evening`。このコレクションの中だけの区別） |
| `description` | string | 情報を入れた JSON 文字列。`{"items":[{"category":"…","source":"…","source_name":"…","text":"…","checked_at":"…","source_updated_at":"…"}]}` |
| `createdAt` | Timestamp | 受信した日時 |

## デプロイ

`deploy.sh` を使ってデプロイします。

```bash
cd functions
./deploy.sh receiveLineMessage
./deploy.sh receiveCheckinMessage
./deploy.sh receiveMuseMessage
```

スクリプトは `src/<function_name>/` 配下の `.env.yaml`（環境変数）と `.secrets`（Secret Manager 参照）を自動検出して `gcloud functions deploy` コマンドに渡します。

### `package-lock.json` の管理

Cloud Build は `npm ci` で依存をインストールするため、`functions/package-lock.json` をコミットしておく必要があります。リポジトリ全体は pnpm ワークスペースですが、このロックは Cloud Functions のビルド専用で、`pnpm-lock.yaml` とは独立しています（ローカルのテスト実行には使われません）。

`functions/package.json` の依存を変更したら、プロジェクトルートで次のコマンドを実行してロックも再生成してください。`functions/` の中で直接 `npm install` は実行しないでください。

```shell
npm --prefix functions run lock:regenerate
```

このコマンドは、node_modules の無い一時ディレクトリへ `package.json` と既存のロックをコピーしてから `npm install --package-lock-only` を実行し、成功したロックだけを `functions/package-lock.json` へ反映します。これにより、pnpm が作った `functions/node_modules`（`.pnpm` へのシンボリックリンク）を npm が取り込んだ壊れたロックの生成を防ぎ、今回変えた依存以外の差分も抑えます。

また、pnpm が公開直後の版を拒否する `minimumReleaseAge`（`pnpm-workspace.yaml`。記載が無ければ 1440 分）を日単位に換算（端数は切り上げ）し、npm の `min-release-age` として渡します。npm も同じだけ待つため、推移的な依存が `pnpm-lock.yaml` より新しい版へ解決されてずれるのを防ぎます。`minimumReleaseAgeExclude` は npm へ引き継ぎません（npm の `min-release-age-exclude` はパッケージ名単位の除外で、版を限った pnpm の除外を表せず、引き継ぐとそのパッケージの全版で待機が外れるため）。

検証は [`scripts/check-functions-lock.mjs`](../scripts/check-functions-lock.mjs) が担い、次の3点を確認します。

- `package-lock.json` が存在すること
- `.pnpm` へのシンボリックリンク（`"link": true`）を取り込んでいないこと
- ロックのルートエントリが `package.json` の `dependencies` / `devDependencies` と一致し、各直接依存がレジストリ URL として記録されていること

このスクリプトは CI（`pnpm test:all`）でも実行されるため、ロックの更新漏れは push した時点で検出されます。`deploy.sh` もデプロイ前に同じ検証を行い、該当すればデプロイせずに中断します。

デプロイ時に検証を省略したい場合は `SKIP_LOCK_CHECK=1 ./deploy.sh <function_name>` で実行します。

なお、ビルドイメージの npm は 10 系のため、ロックが無いと buildpack が実行する `npm install --package-lock-only` が `vitest` の peer 依存解決でクラッシュします（`Cannot read properties of null (reading 'edgesOut')`）。ロックをコミットしておくことは、この回避も兼ねています。

### 環境変数（`.env.yaml`）

`.env.yaml` は関数ごとに `src/<function_name>/` へ置きます（コミットしない）。

#### `receiveLineMessage`

| 変数名 | 用途 |
|---|---|
| `LINE_USER_ID` | LINEのユーザーID |
| `AWS_REGION` | AWS リージョン |
| `EC2_INSTANCE_ID` | SSM コマンドの送信先 EC2 インスタンス ID |
| `EC2_COMMAND_TEMPLATE` | EC2 上で実行するシェルコマンドのテンプレート（`{MODE}` をモード名に、`{TARGET_DOC_ID}` / `{POSTED_DATE}` を応答対象の情報に置換） |
| `CLOUDINARY_CLOUD_NAME` | 受け取った画像の保存先の Cloudinary の Cloud Name（ルート `.env` と同じ値） |
| `CLOUDINARY_RECEIVED_IMAGE_ASSET_FOLDER` | 受け取った画像の保存フォルダ（任意。送信画像の `aoi_daily` とは分ける） |

#### `receiveCheckinMessage`

| 変数名 | 用途 |
|---|---|
| `LINE_USER_ID` | LINEのユーザーID（碧衣と同じプロバイダーのため、`receiveLineMessage` と同じ値） |
| `CLOUDINARY_CLOUD_NAME` | 受け取った画像の保存先の Cloudinary の Cloud Name（ルート `.env` と同じ値） |
| `CLOUDINARY_RECEIVED_IMAGE_ASSET_FOLDER` | 地写で受け取った画像の保存フォルダ（任意。碧衣で受け取った画像のフォルダとは分ける） |

AWS 関係の変数は不要です（EC2 を起動しないため）。

#### `receiveMuseMessage`

環境変数は使いません（`.env.yaml` は不要です）。

### シークレット（`.secrets` / Secret Manager）

#### `receiveLineMessage`

| 変数名 | 用途 |
|---|---|
| `LINE_CHANNEL_SECRET` | LINE 署名検証用チャンネルシークレット |
| `AWS_ACCESS_KEY` | AWS 認証情報（アクセスキー ID） |
| `AWS_SECRET_KEY` | AWS 認証情報（シークレットアクセスキー） |
| `LINE_ACCESS_TOKEN` | 受け取った画像を LINE から取得するためのチャネルアクセストークン（碧衣のチャネル。ルート `.env` と同じ値） |
| `CLOUDINARY_API_KEY` | 受け取った画像を Cloudinary へ保存するための API Key（ルート `.env` と同じ値） |
| `CLOUDINARY_API_SECRET` | 受け取った画像を Cloudinary へ保存するための API Secret（ルート `.env` と同じ値） |

#### `receiveCheckinMessage`

| 変数名 | 用途 |
|---|---|
| `CHECKIN_LINE_CHANNEL_SECRET` | 地写の LINE 署名検証用チャンネルシークレット |
| `CHECKIN_LINE_ACCESS_TOKEN` | 地写で受け取った画像を LINE から取得するためのチャネルアクセストークン（地写のチャネル） |
| `CLOUDINARY_API_KEY` | `receiveLineMessage` と共用 |
| `CLOUDINARY_API_SECRET` | `receiveLineMessage` と共用 |

#### `receiveMuseMessage`

| 変数名 | 用途 |
|---|---|
| `MUSE_API_TOKEN` | Muse からのリクエストを照合するトークン。推測できない長い値を使う（作り方は [../muse/README.md](../muse/README.md) の「準備」） |

#### Secret Manager への登録

`.secrets` で参照するシークレットは、**デプロイより前に** Secret Manager へ登録しておく必要があります。未登録のシークレットを参照すると、デプロイが失敗します。`receiveCheckinMessage` を初めてデプロイする前には、`CHECKIN_LINE_CHANNEL_SECRET` と `CHECKIN_LINE_ACCESS_TOKEN` を新たに登録してください（Cloudinary の2つは登録済みのものを共用します）。`receiveMuseMessage` の前には、`MUSE_API_TOKEN` を登録してください。

- シークレットの名前は、`.secrets` の右辺（`ENV_VAR_NAME=SECRET_NAME:VERSION` の `SECRET_NAME`）に合わせる
- 関数の実行サービスアカウント（既定では Compute Engine のデフォルトサービスアカウント）に、各シークレットの `roles/secretmanager.secretAccessor` を付与する。プロジェクト単位で付与済みなら不要
- 値の末尾に改行を入れない。受け取った画像の保存処理は前後の空白を取り除くが、`LINE_CHANNEL_SECRET` などの既存の値はそのまま使われる

値をシェルの履歴に残さず、末尾の改行も付けずに登録する例です。

```bash
read -rs VALUE && printf '%s' "$VALUE" | gcloud secrets create LINE_ACCESS_TOKEN --replication-policy=automatic --data-file=-; unset VALUE

gcloud secrets add-iam-policy-binding LINE_ACCESS_TOKEN \
  --member="serviceAccount:<実行サービスアカウント>" \
  --role="roles/secretmanager.secretAccessor"
```
