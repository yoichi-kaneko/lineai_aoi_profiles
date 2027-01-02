# 開発ガイド

この文書は、開発タスクで必要になったときに読む詳細ガイドです。常時適用する短い規則は [AGENTS.md](../../AGENTS.md) を正本とします。碧衣の日次実行には適用しません。

## ディレクトリの役割

ファイル単位の構成図は [README.md](../../README.md) の「5. ファイル構成について」を正本とし、ここでは各ディレクトリが何を受け持つかだけを示します。ファイルを追加・削除したときに構成説明を更新するのは [AGENTS.md](../../AGENTS.md) と README.md です（[構成変更時の文書更新](git-workflow.md#構成変更時の文書更新)）。本文書は、ディレクトリの役割や編集先が変わったときに更新します。

| 場所 | 受け持つもの |
|---|---|
| `README.md` | 利用者向けの説明と、ファイル単位の構成図 |
| `AGENTS.md` | 開発・レビューの常時規則と、上位の構成 |
| `docs/agent/` | 開発・Git 運用・レビューの詳細規則。本文書は、変更内容から正本へたどる早見表を持つ |
| `aoi.md` | 碧衣の全体の入口。モード一覧と、モード間で受け渡す記録の索引 |
| `modes/` | 各モード固有の手順の順序と例外 |
| `.claude/rules/` | 碧衣が常時適用する約束（キャラクター、利用者、メッセージ作法、制約） |
| `.claude/docs/` | 碧衣が必要なときだけ読む判断手順とスキーマ |
| `assets/` | 画像・動画の生成ガイドラインと素材、下描き用の3Dデータ（`assets/blockout/`）。`assets/archives/` は旧版の保管用で、現行の手順からは参照しない |
| `.agents/skills/` | Claude Code と Codex が共有する開発 Skill の正本と、サードパーティの Skill（`skills-lock.json` に載っているもの。直接編集しない） |
| `.claude/skills/` | 共有開発 Skill の生成物（直接編集しない）と、碧衣の実行用 Skill の定義 |
| `src/`、`test/` | ローカルで動く CLI と判断処理、そのテスト。`test/` は `src/` のモジュール単位に合わせる |
| `viewer/` | 下描き用の3Dデータをブラウザで確認する画面。データの検証と描画は `src/blockout/` を使い、ここには画面の操作だけを置く。テストは `test/viewer/` に置く |
| `functions/` | ルートとは別にデプロイする、LINE Webhook と Muse からの情報の受信（Cloud Functions）。テストは `functions/test/` に置く |
| `muse/` | 外部の AI エージェント「Muse」との連携の説明（`README.md`）と、Muse が公開 URL から直接読む手順書（`instructions.md`）。エンドポイントの URL やトークンは書かない |
| `scripts/` | 開発・検査用の処理（共有 Skill の同期、`functions/package-lock.json` の検査と再生成）。テストは `test/scripts/` に置く |
| `.claude/hooks/`、`.codex/`、`.github/workflows/` | クラウドセッションの環境準備と CI |
| `.claude/settings.json`、`.cursor/`、`.coderabbit.yaml` | 各ツール固有の設定と、`AGENTS.md` へ誘導する入口 |

## 変更内容ごとの編集先

### プロファイルとモード

| 変更内容 | 主な編集先 |
|---|---|
| 共通フロー、モード構成、モード間の受け渡し | `aoi.md` |
| キャラクター、利用者、制約 | `.claude/rules/aoi_character.md`、`.claude/rules/aoi_user_profile.md`、`.claude/rules/aoi_constraints.md` |
| 宛先（個人・家族グループ・SNS）ごとのメッセージ作法 | `.claude/rules/aoi_messaging.md` |
| 暁・望・小夜 | `modes/morning.md`、`modes/noon.md`、`modes/night.md` |
| 入山・山小屋到着・下山 | `modes/up_mountain.md`、`modes/stay_mountain.md`、`modes/off_mountain.md`。3モードと望の山行判定に共通する手順は `.claude/docs/mountain_notice_guide.md` |
| 響（LINE での呼びかけへの応答） | `modes/talk.md` |
| 週次（結星） | `modes/weekly.md` |
| LINE の本文を送る前の確認 | `.claude/docs/message_proofreading.md`（呼び出しは `aoi.md` の「共通ステップ：LINE本文の確認」と各モードの送信の手順） |
| モード横断の実行手順とスキーマ | `.claude/docs/*.md` |

プロファイルには現在有効な判断材料だけを書きます。移行や仕様変更の経緯は追記しません。

### SNS 投稿（綴葉）

| 変更内容 | 主な編集先 |
|---|---|
| 代筆の手順 | `modes/scribe.md` |
| 投稿本文の作法 | `.claude/rules/aoi_messaging.md` の「SNS宛（destination: sns）」 |
| 投稿本文の外部レビュー（codex）の依頼文 | `.claude/docs/codex_review.md` の観点セット `scribe_post`。依頼文に添える yomiyasu の手順のファイルは `src/codex/review.ts` |
| 活動記録の読み解き | `.claude/docs/yamap_activity_guide.md`（取得は `fetch_yamap_activity` Skill と `src/yamap/`） |
| レポート画像 | `assets/scribe_image_guideline.md`（QR コードの埋め込みは `embed_qr_code` Skill と `src/image/embed_qr.ts`） |
| 投稿の処理 | `.claude/skills/post_twitter/SKILL.md`、`src/twitter/` |

### 画像制作

| 変更内容 | 主な編集先 |
|---|---|
| 日々の画像（小夜・帰灯・響など）の構図と情景 | `assets/image_guideline.md`。山行シーンの構図は `assets/image_guideline_hike.md`、記述例は `assets/image_guideline_samples.md` |
| 小夜の画像テーマの抽選 | `.claude/docs/night_image_theme.md` |
| 綴葉のレポート画像 | `assets/scribe_image_guideline.md` |
| 結星の投影画像 | `assets/weekly_image_guideline.md` |
| 結星の投影画像から作る動画 | `assets/weekly_video_guideline.md`、`src/image/build_video_frames.ts`、`src/gemini/generate_video.ts`、`src/cloudinary/upload_video.ts` |
| 生成時に添付する参考画像と設定資料 | `assets/images/` |
| 3Dの下描きを使う条件 | `assets/image_guideline.md` セクション8③ |
| 3Dの下描きの作り方・プロンプトの書き方・写り込みの確認 | `.claude/docs/blockout_guide.md`、`.claude/skills/render_blockout/SKILL.md` |
| 下描き用の部屋と人形のデータ | `assets/blockout/`（書き方は同ディレクトリの `README.md`） |
| 下描きの部品・描画・PNG 出力 | `src/blockout/`、`test/blockout/` |
| 下描き用データの確認画面 | `viewer/`、`test/viewer/` |
| 画像プロンプトの外部レビューと、生成した画像の評価（codex）の依頼文 | `.claude/docs/codex_review.md` |
| 画像生成ログとフィードバックのスキーマ | `.claude/docs/image_log_schema.md`、`.claude/docs/image_feedback_schema.md` |
| ガイドラインの定期見直し | `.claude/skills/review_image_feedback/SKILL.md` |
| 画像生成の処理 | `.claude/skills/generate_gpt_image/SKILL.md`、`src/openai/` |

### Skill と TypeScript

| 変更内容 | 主な編集先 |
|---|---|
| 開発 Skill（Claude Code と Codex で共有） | `.agents/skills/{skill_name}/`。Skill を追加・削除したときは `scripts/sync-agent-config.mjs` の `skillNames` も更新する |
| サードパーティの Skill | 直接編集せず、下の「サードパーティの Skill の導入と更新」に従って入れ直す |
| 碧衣の実行用 Skill の定義 | `.claude/skills/{skill_name}/SKILL.md` |
| Skill の実装とテスト | `src/{module}/`、`test/{module}/` |
| LINE Webhook | `functions/src/`、`functions/test/` |
| Muse からの情報の受信 | 受信と検証は `functions/src/receiveMuseMessage/`、Muse への手順は `muse/instructions.md`、碧衣の読み方は `.claude/docs/muse_message_guide.md`。分類・件数・本文の例が受け側と一致することを `functions/test/receiveMuseMessage/handler.test.ts` で確かめる |
| Firestore の `notes` の `type` | `src/firebase/noteTypes.ts`（値と説明の正本）。Webhook が扱う値は `functions/src/firebase/noteTypes.ts` にも置き、Webhook が書き込む値がルートと一致することを `test/firebase/noteTypes.test.ts` で確かめる |
| 開発・検査用の処理 | `scripts/`、`test/scripts/` |

共有 Skill の `.claude/skills/` 側は生成物です。正本を編集して `pnpm agent-config:sync` を実行し、`pnpm agent-config:check` で一致を確認します。`.agents/skills/` に、`skillNames` にも `skills-lock.json` にも載っていないディレクトリがあると、同期も検査も失敗します。

### サードパーティの Skill の導入と更新

配布元の Skill は [`skills`](https://github.com/vercel-labs/skills) の CLI で入れ、ファイルと `skills-lock.json`（配布元・版・コミット・内容のハッシュ）を一緒にコミットします。EC2 やクラウドセッションは、チェックアウトするだけで同じ版を使えます。

| Skill | 配布元 | 用途 |
|---|---|---|
| `natural-japanese` | [coji/natural-japanese](https://github.com/coji/natural-japanese) | LINE の本文を送る前の確認（`.claude/docs/message_proofreading.md`） |
| `yomiyasu` | [nanaism/yomiyasu](https://github.com/nanaism/yomiyasu) | X の投稿本文の codex レビュー（`.claude/docs/codex_review.md` の `scribe_post`） |

導入するときも版を上げるときも、タグを指定して次の形で実行します。

```bash
DISABLE_TELEMETRY=1 npx -y skills@1.13.1 add coji/natural-japanese@v2.0.0 --skill natural-japanese -a codex --copy --no-gitignore -y
DISABLE_TELEMETRY=1 npx -y skills@1.13.1 add nanaism/yomiyasu@v3.6.1 --skill yomiyasu -a codex --copy --no-gitignore -y
```

- **置き場所は `.agents/skills/` だけにする**（`-a codex`）。`.claude/skills/` にも置くと、Claude Code が説明文を見て、対象外の文章（申し送り、Todoist のタスクなど）にも使うおそれがあるためです。
- **`--copy` を付ける**。Windows のチェックアウトでも使えるよう、シンボリックリンクを作りません。
- **ファイルを手元で書き換えない**。このリポジトリでの使い方は、Skill の中ではなく、それを読む側の手順に書きます。手元で変更していないかは `npx -y skills@1.13.1 check` で確かめられます。
- **使うのは文章で書かれた手順だけ**。どちらの Skill も、スクリプト（lint など）は実行しません。そのため、実行環境に Python や uv は要りません。
- **新しい版は、配布元のタグで確かめる**。`check` が見るのは `skills-lock.json` に記録したタグだけで、新しいタグが出ていても「最新」と表示します。`git ls-remote --tags --refs --sort=-v:refname https://github.com/{配布元}` か、配布元のリリースのページで確かめてください。
- **版を上げたら、参照している見出しを確かめる**。`.claude/docs/message_proofreading.md` と `.claude/docs/codex_review.md` は、使う節を見出しで指しています。
- **ライセンス**: 配布元の表記を [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md) に載せます。Skill を追加・削除したときや、配布元の表記が変わったときは、同じ変更で更新します。
- **レビュー**: 内容はレビューの対象外です（[レビュー方針](review-policy.md#サードパーティの-skill)）。Skill を追加・削除したときは、`AGENTS.md`、レビュー方針、`.coderabbit.yaml`、`.cursor/BUGBOT.md` の対象外の一覧も更新します。

## TypeScript 実装

- 実行形式は `pnpm exec tsx src/{module}/{entry}.ts [引数]` とする。
- `src/{module}/` からリポジトリルートの `.env` を読み込む。
- 通常の CLI は失敗を標準エラーへ出し、終了コード 1 で終了する。
- `src/codex/review.ts` は日次処理の補助工程であるため、`unavailable`、`timeout`、`error` もステータスとして返し、引数不正だけを終了コード 1 とする。
- テストしたい判断ロジックは I/O から分離して export する。`main()` は直接実行時だけ呼び、import で外部処理を開始しない。
- Firestore CLI は `src/firebase/client.ts` の `initFirestore()`、`withFirestoreTimeout()`、`finishFirestoreCli()`、`handleFirestoreCliError()` を使用する。Firestore を個別に構築せず、`initializeApp` / `getFirestore` も書かない。`initFirestore()` は firebase-admin の `getFirestore()` を経由せず、サービスアカウントの認証クライアントを `auth` として渡して Firestore を直接構築する（`getFirestore()` が渡す `credentials` オプションは google-auth-library 11 以降で非推奨警告を出すため）。
- JSON 形式の資格情報は `src/util/credentials.ts` の `loadJsonCredential()` で読み、`readFileSync` でパスを直接読み込まない。Google OAuth の資格情報とトークンには `src/util/google_oauth.ts` の共通処理も使う。
- Firestore の `date`（記録の対象となる JST の暦日）は `src/firebase/calendarDate.ts` で変換する。書き込みは `toStoredCalendarDate()`（JST の年月日を UTC 00:00 で表す。Webhook の `functions/src/lib/jstDate.ts` と同じ表現）、読み取りは `resolveJstCalendarDateRange()`（JST の1日分の範囲。過去に JST 00:00 で書かれた値も拾う）を使い、`new Date(year, month - 1, day)` のような実行環境のローカル時刻で組み立てない。`createdAt` などの実時刻は丸めない。

## パッケージ管理と検査

pnpm を使用し、バージョンは `package.json` の `packageManager` に従います。依存追加時は `package.json` と `pnpm-lock.yaml` を同じ変更に含めます。

```text
pnpm install --frozen-lockfile
pnpm test
pnpm test:watch
pnpm test:functions
pnpm test:all
pnpm typecheck
```

`pnpm typecheck` は、ルートと `viewer/` を別々の設定で検査します。`viewer/` の設定は Node.js の型を含まないため、`viewer/` から読む `src/blockout/` の処理に Node.js の機能が混ざると失敗します（PNG 出力の `render_blockout.ts` だけは、`viewer/` から読まないため例外です）。

`pnpm test:all` は共有 Skill の同期検査、`functions/package-lock.json` の健全性検査、ルートのテスト、`functions` のテストを実行します。テストは外部 API に接続しない純関数を中心とし、取得失敗の実例を修正するときは再現用フィクスチャを先に追加します。詳細は [test/README.md](../../test/README.md) を参照してください。

## 環境変数と秘密情報

- 必要な値と説明は `.env.example` を正本とする。
- `.env`、サービスアカウント、API キー、アクセストークンをコミットしない。
- ログと例外へ秘密情報や LINE メッセージ本文などの PII を含めない。
- 碧衣の手順で環境変数の値（画像生成モデル名など）が必要な場合は、`.env` を直接読ませず `src/util/get_public_env.ts` で取得させる。取得できるのは同ファイルの `PUBLIC_ENV_KEYS` に載せた変数だけで、秘密情報に当たる変数は加えない。
- Node.js のバージョンはリポジトリ直下の `.nvmrc` を正本とする。CI（`.github/workflows/test.yml`）は `actions/setup-node` の `node-version-file` で、Claude Code のクラウドセッションは `.claude/hooks/session-start.sh` が、Codex cloud のセットアップは `.codex/setup.sh` が、いずれもこのファイルを読むため、これらの環境向けには `.nvmrc` だけを書き換えれば足りる。
- 唯一の例外が Cloud Functions の実行環境で、デプロイ先のランタイムは `.nvmrc` を読めないため `functions/deploy.sh` の `--runtime` に直接書く。バージョンを変えるときは、`.nvmrc` と `functions/deploy.sh` の2ファイルを必ず同じメジャーへ揃えて更新する。
- Claude Code のクラウドセッションでは `.claude/hooks/session-start.sh` が、Codex cloud では `.codex/setup.sh` が、`.nvmrc` の Node.js を nvm で用意したうえで `pnpm install --frozen-lockfile` を実行する。どちらもセットアップスクリプト内の `PATH` 変更が後続処理へ残らないため、各環境で後続シェルの `PATH` に用意されるディレクトリへ Node.js コマンドの symlink を配置する。Codex のセットアップ実行中の `PATH` には `/opt/codex/codex-path` が含まれない場合もあるため、そのディレクトリの存在と書き込み権限を確認し、実行時の `PATH` 自体は必須としない。ローカルでは自動実行されないため、必要に応じて手動で Node.js と依存関係を導入する。
- Codex cloud の対象リポジトリの環境設定で、セットアップスクリプトに `bash .codex/setup.sh` を登録する。キャッシュ再開時にも `.nvmrc` と依存関係を反映する場合は、メンテナンススクリプトにも同じコマンドを登録する。詳細は [OpenAI のクラウド環境ドキュメント](https://learn.chatgpt.com/docs/environments/cloud-environment) を参照する。
- クラウドセッションでは、`FIREBASE_CONFIG_JSON`、`GOOGLE_OAUTH_CREDENTIALS_JSON`、`GOOGLE_OAUTH_TOKENS_JSON` に JSON の中身または base64 を渡せる。これらは対応するパス指定より優先される。設定方法と安全上の注意は [README.md](../../README.md) の「クラウドセッションへの資格情報の受け渡し」を参照する。

## 一時ファイル

`tmp/` は `send_daily_line.sh` が実行ごとに掃除する、碧衣の処理専用領域です。開発中の下書きや PR 本文にはリポジトリ外のスクラッチ領域を使います。

下記の Skill が使う一時ファイル名は**固定**のため、実行が並走すると互いに上書きします。呼びかけの都度起動される響（`talk`）モードの追加により並走がありうるようになったため、`send_daily_line.sh` は `tmp/.runner.lock` に対する `flock` で実行を直列化します（詳細は [README.md](../../README.md) の「作業領域（tmp/）の直列化」）。

- 一時ファイル名を新たに増やす場合も、実行ごとに分けるのではなく**固定名のまま**にし、直列化に委ねてください。ディレクトリを分けても `refresh_tmp.sh` の掃除からは守られません。
- `refresh_tmp.sh` はドット始まりのファイル（`.empty` / `.runner.lock`）を掃除の対象外とします。制御用のファイルをここへ足す場合もドット始まりにしてください。
- 対話起動の Skill（`run_aoi_daily` / `run_aoi_scribe` / `run_aoi_weekly`）は `refresh_tmp.sh` を直接呼ばず、`prepare_interactive_run.sh` を通します。中断条件の確認を掃除より先に行い、掃除は `tmp/.runner.lock` を待たずに取れたときだけ、そのロックの内側で行います。ロックは開始前処理の終了とともに解放されるため、対話中の本体を他の実行と重ねない運用は README の「作業領域（tmp/）の直列化」に従います。

複数行テキストを受け取る次の Skill は、シェル引数ではなく指定された `tmp/` 内のファイルを介して実行します。

- `send_line_text`、`send_line_image`、`send_line_video`、`send_line_audio`
- `put_firestore_doc`、`put_todoist_task`
- `generate_gpt_image`

ファイル名と引数は各 Skill の `SKILL.md` を参照してください。

## データ分離に関する実装方針

- Todoist のコメントは、碧衣宛と `【対応方針】` / `[対応方針]` で始まる開発方針を分離する。通常取得では開発方針を除外し、`dev_apply_todoist_request` だけが読む。
- 画像の `image_logs`、`image_feedback`、`image_feedback_reviews`、`blockout_drafts` は `notes` と別コレクションに置き、日次モードの通常コンテキストへ混ぜない。同じ日に複数枚を扱うため、評価の対象は `image_id` / `target_image_id` で個別に指定できる。
- スキーマとモード固有の扱いは `.claude/docs/*_schema.md` を参照する。
