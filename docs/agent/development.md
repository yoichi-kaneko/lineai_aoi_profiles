# 開発ガイド

この文書は、開発タスクで必要になったときに読む詳細ガイドです。常時適用する短い規則は [AGENTS.md](../../AGENTS.md) を正本とします。碧衣の日次実行には適用しません。

## ディレクトリ構成

```text
lineai_aoi_profiles/
├── AGENTS.md                 # 開発・レビューの共通常時指示
├── CLAUDE.md                 # Claude Code のモード切り替え
├── README.md                 # プロジェクト概要と利用者向け説明
├── aoi.md                    # 碧衣のメインプロファイル
├── deploy.sh                 # EC2 のチェックアウト更新と pnpm 依存関係のインストール
├── send_daily_line.sh        # 碧衣のモードを起動する runner
├── prepare_interactive_run.sh # 対話起動の開始前処理（中断条件の確認とロック内での tmp/ の掃除）
├── refresh_tmp.sh            # 作業領域 tmp/ の掃除
├── assets/                   # 画像・綴葉のガイドと素材
├── modes/                    # 暁・望・小夜・登山・綴葉・響・結星のモード定義
├── src/                      # Skill の TypeScript 実装
├── test/                     # ルート src・scripts とシェルスクリプトに対するテスト
├── functions/                # LINE Webhook の Cloud Functions とテスト
├── scripts/
│   ├── sync-agent-config.mjs    # 共有 Skill の同期・差分検査
│   ├── check-functions-lock.mjs # functions/package-lock.json の健全性検査
│   ├── regenerate-functions-lock.mjs # functions/package-lock.json の安全な再生成
│   └── regenerate-functions-lock.d.mts # 上記が export する判断ロジックの型宣言（テスト用）
├── docs/
│   └── agent/
│       ├── development.md    # 本文書
│       ├── git-workflow.md   # Git・PR 運用
│       └── review-policy.md  # コードレビュー方針
├── .agents/
│   └── skills/               # 共有開発 Skill の正本
│       ├── dev_ship_change/
│       ├── dev_apply_pr_review/
│       ├── dev_apply_todoist_request/
│       ├── dev_handle_renovate_pr/
│       └── dev_bundle_renovate_prs/
├── .claude/
│   ├── hooks/                # Claude Code 専用フック
│   ├── rules/                # 碧衣の常時ルール
│   ├── docs/                 # 碧衣の実行に使う補助資料
│   ├── settings.json         # Claude Code 専用設定
│   └── skills/               # 共有 Skill の生成物と Claude 専用 Skill
├── .cursor/
│   └── BUGBOT.md             # Bugbot 固有の入口
└── .github/workflows/test.yml
```

## 変更内容ごとの編集先

### プロファイルとモード

| 変更内容 | 主な編集先 |
|---|---|
| 共通フロー・モード構成 | `aoi.md` |
| キャラクター、利用者、メッセージ作法、制約 | `.claude/rules/*.md` |
| 暁・望・小夜 | `modes/morning.md`、`modes/noon.md`、`modes/night.md` |
| 入山・山小屋到着・下山 | `modes/up_mountain.md`、`modes/stay_mountain.md`、`modes/off_mountain.md` |
| SNS 代筆 | `modes/scribe.md` |
| 週次（結星） | `modes/weekly.md` |
| 画像生成 | `assets/image_guideline*.md` |
| 綴葉の画像 | `assets/scribe_image_guideline.md` |
| 結星の画像 | `assets/weekly_image_guideline.md` |
| モード横断の実行手順 | `.claude/docs/*.md` |

プロファイルには現在有効な判断材料だけを書きます。移行や仕様変更の経緯は追記しません。

### Skill と TypeScript

- Claude Code 専用 Skill の定義: `.claude/skills/{skill_name}/SKILL.md`
- Claude Code と Codex が共有する開発 Skill の正本: `.agents/skills/{skill_name}/SKILL.md`
- Skill の実装: `src/{module}/`
- テスト: `test/{module}/`

共有 Skill の `.claude/skills/` 側は生成物です。正本を編集して `pnpm agent-config:sync` を実行し、`pnpm agent-config:check` で一致を確認します。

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
pnpm exec tsc --noEmit
```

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

- `send_line_text`、`send_line_image`、`send_line_audio`
- `put_firestore_doc`、`put_todoist_task`
- `generate_gpt_image`

ファイル名と引数は各 Skill の `SKILL.md` を参照してください。

## データ分離に関する実装方針

- Todoist のコメントは、碧衣宛と `【対応方針】` / `[対応方針]` で始まる開発方針を分離する。通常取得では開発方針を除外し、`dev_apply_todoist_request` だけが読む。
- 画像の `image_logs`、`image_feedback`、`image_feedback_reviews` は `notes` と別コレクションに置き、日次モードの通常コンテキストへ混ぜない。同じ日に複数枚を扱うため、評価の対象は `image_id` / `target_image_id` で個別に指定できる。
- スキーマとモード固有の扱いは `.claude/docs/*_schema.md` を参照する。
