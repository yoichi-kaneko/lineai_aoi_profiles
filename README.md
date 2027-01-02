# LINE AI「碧衣（あおい）」プロファイル

## 1. はじめに

このドキュメントは、LINE AI「碧衣（あおい）」のプロファイル定義に関するリポジトリの概要を説明するものです。
各セクションの詳細は随時更新されます。

## 2. このリポジトリについて

LINE AI「碧衣」のキャラクター設定や応答プロファイルを管理するリポジトリです。
プロファイルの定義・更新・バージョン管理を行います。

## 3. 開発環境のセットアップ

ローカルでスキルを実行する場合（対話モードの `run_aoi_daily`、手動での `pnpm exec tsx` 実行など）は、プロジェクトルートで以下の手順を行ってください。

### 前提条件

- [Node.js](https://nodejs.org/)（LTS 推奨）
- [pnpm](https://pnpm.io/)（`package.json` の `packageManager` に合わせる）
- [Codex CLI](https://github.com/openai/codex)（任意）— 生成物のレビューと、生成した画像の評価（`review_with_codex`）に使用します。**未導入でも構いません**。その場合はレビューがスキップされるだけで、碧衣の各モードは最後まで完走します

### 手順

```bash
# 1. リポジトリをクローンしたらプロジェクトルートへ移動
cd lineai_aoi_profiles

# 2. npm パッケージをインストール
pnpm install

# 3. 環境変数を設定
cp .env.example .env
# .env を編集して各 API キー・認証情報を設定

# 4. （任意）Codex CLI を導入してレビュー工程を有効にする
npm install -g @openai/codex
printenv OPENAI_API_KEY | codex login --with-api-key   # API キーを標準入力から渡す（対話不要。headless 向け）
codex --version              # 動作確認
```

日次実行を担う EC2 側でレビューを効かせる場合も、上記の手順4を同じように実行してください。`~/.codex/config.toml` は最小構成で構いません（モデルは `.env` の `CODEX_REVIEW_MODEL` が未設定のとき、この設定の既定値が使われます）。**認証が切れた場合もレビューがスキップされるだけで、日次処理は完走します**。

### EC2 へのデプロイ

EC2 のチェックアウトを更新するときは、リポジトリルートの [deploy.sh](deploy.sh) を実行します。実行環境には Git、Node.js（`.nvmrc` に合わせる）、pnpm（`package.json` の `packageManager` に合わせる）が必要です。

```sh
cd lineai_aoi_profiles
sh deploy.sh
```

スクリプトは自身の配置先を作業ディレクトリにし、以下を順に実行します。

1. `git fetch --depth 1 origin main` で最新の `main` を取得する。
2. `git reset --hard origin/main` でチェックアウトを更新する。
3. `git reflog expire --expire=now --all` と `git gc --prune=now --quiet` で履歴・不要オブジェクトを整理する。
4. `pnpm install --frozen-lockfile` で更新後のロックファイルに従って依存関係をインストールする。

従来の `git deploy` と同様に、追跡ファイルの未コミット変更は上書きされ、ローカルのコミットも `origin/main` に置き換わります。また、`origin/main` に新しい追跡ファイルが追加され、同じパスに EC2 側の未追跡ファイルがある場合、その未追跡ファイルは削除されます。途中の処理が失敗した場合は非ゼロの終了コードで停止します。依存関係のインストールが失敗した場合も、Git の更新は反映済みです。

既存の `git deploy` alias を使っている環境では、このスクリプトを含む `main` を一度 `git deploy` で取り込んでから、以後は `sh deploy.sh` を使用します。Cloud Functions のデプロイ手順は [functions/README.md](functions/README.md) を参照してください。

### Codex cloud のコンテナセットアップ

Codex cloud では `.codex/setup.sh` が `.nvmrc` に従って Node.js を用意し、`package.json` の `packageManager` の版の pnpm を npm で導入したうえで、pnpm の依存関係をインストールします（Node.js 25 以降は Corepack を同梱しないため、Corepack は使いません）。外部パッケージレジストリへの接続に環境の HTTP(S) プロキシが必要な場合は、Node.js にプロキシ環境変数を使用させるため、次のように実行してください。

```bash
NODE_USE_ENV_PROXY=1 bash .codex/setup.sh
```

`NODE_USE_ENV_PROXY=1` を指定しない場合、そのような環境では Node.js がプロキシを経由せず、`pnpm install` がネットワークエラーで失敗することがあります（npm による pnpm の導入は、npm 自身が `HTTP_PROXY` / `HTTPS_PROXY` を読みます）。`nvm install` は Node.js 起動前に curl 等で実行されるため `NODE_USE_ENV_PROXY` の対象外です。`nvm install` 自体がプロキシを必要とする場合は、シェル側の `HTTP_PROXY` / `HTTPS_PROXY` など、nvm のダウンロードクライアント向けの設定を別途用意してください。

### クラウドセッションへの資格情報の受け渡し

ブラウザのクラウドセッション（Claude Code on the web）はコンテナが揮発的で、`.env` や資格情報の JSON ファイルを持ち込めません。渡せるのは環境側に登録した環境変数だけです。そのため、ファイルのパスを渡す従来の環境変数に加えて、**JSON の中身を直接渡す環境変数**を用意しています。中身が設定されていればそちらが優先され、無ければ従来どおりファイルを読みます（ローカルの動作は変わりません）。

| 中身を渡す環境変数 | 従来のパス指定 | 内容 |
|---|---|---|
| `FIREBASE_CONFIG_JSON` | `FIREBASE_CONFIG_PATH` | Firebase サービスアカウント JSON |
| `GOOGLE_OAUTH_CREDENTIALS_JSON` | `GOOGLE_OAUTH_CREDENTIALS` | Google OAuth クライアントのキーファイル（`gcp-oauth.keys.json`） |
| `GOOGLE_OAUTH_TOKENS_JSON` | `GOOGLE_SKILLS_TOKEN_PATH` | `tokens.json`（アカウントモードごとのトークン束） |

値は生の JSON でも、その base64 でも構いません。改行や引用符の扱いは入力欄によって異なるため、base64 を推奨します。

```bash
base64 -w0 gcp-oauth.keys.json                # Linux
base64 -i gcp-oauth.keys.json | tr -d '\n'    # macOS
```

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("gcp-oauth.keys.json"))   # Windows / PowerShell
```

Google OAuth を使う場合、キーファイルだけでは動きません。**`tokens.json` も必要**です。`src/google_calendar/auth.ts`（および `src/google_drive/auth.ts`）はブラウザでの同意と `localhost` へのリダイレクトを前提とするため、クラウドセッションでは実行できません。ローカルで認証を済ませ、できた `tokens.json` の中身を `GOOGLE_OAUTH_TOKENS_JSON` に渡してください。リフレッシュしたアクセストークンをファイルへ書き戻す処理は無いため、コンテナが毎回作り直されても `refresh_token` があれば動きます。逆に `refresh_token` が失効した場合はクラウド側で復旧できず、ローカルで再認証してから環境変数を貼り直す必要があります（OAuth 同意画面が「テスト」ステータスのままだと `refresh_token` は7日で失効します）。

認証で要求する権限は、`src/util/google_oauth.ts` の `GOOGLE_OAUTH_SCOPES` で定めています（カレンダーの予定と Drive の、どちらも読み取り専用）。**権限を狭めたときは、再認証だけでは足りません。** 再認証しても、以前の広い権限の `refresh_token` は有効なまま残るためです。次の順で切り替えてください。

1. Google アカウントの[サードパーティ製のアプリとサービス](https://myaccount.google.com/connections)で、このアプリの接続を削除する。同じ Google Cloud プロジェクトで発行したトークンがすべて無効になるため、手順3が終わるまで、カレンダーと Drive を読む処理は失敗する。碧衣の定期実行の時間を避けて行う
2. ローカルで `pnpm exec tsx src/google_calendar/auth.ts` を実行して再認証し、最後に表示される「スコープ」が読み取り専用の2つだけであることを確かめる
3. できた `tokens.json` を EC2 へ配置し、クラウドセッションを使う場合は `GOOGLE_OAUTH_TOKENS_JSON` も貼り直す

資格情報を環境変数に置くと、そのセッションで動くすべてのコマンドから読める状態になります。Firebase のサービスアカウントは必要最小限の権限に絞り、漏洩が疑われる場合は鍵の再発行（GCP コンソール）や OAuth の取り消し（Google アカウントのセキュリティ設定）を行ってください。

### スキル実行時の注意

- 処理の実装は `src/` 配下にあり、依存パッケージ（`cheerio` など）はルートの `package.json` で一元管理しています。
- `.claude/skills/`（または `~/.claude/skills/` にリンクされたスキル）には `SKILL.md` のみが置かれ、`node_modules` は含まれません。**コマンドは必ずプロジェクトルートから** `pnpm exec tsx src/...` の形式で実行してください。
- `random_choice` は通常は等確率で抽選します。選択肢ごとの重みを指定する場合のみ、`--weighted` と `選択肢:重み` 形式を使用します（詳細は [random_choice](.claude/skills/random_choice/SKILL.md)）。
- YAMAP の計画書・活動記録の取得（`fetch_yamap_plan` / `fetch_yamap_activity`）は、DOM のクラス名を辿るスクレイピングではなく、ページに埋め込まれたデータ（Next.js の `__NEXT_DATA__` JSON）を読み取る方式です（`cheerio` はその埋め込み JSON の取り出しにのみ使用）。いずれも素の HTTP GET でページを取得し、ブラウザによるレンダリングは行いません（ネットワーク接続のみ必要）。活動記録の読み解き方は[ガイド](.claude/docs/yamap_activity_guide.md)を参照してください。

### 自動テスト

`src/` の純関数（ネットワークへ出ない処理）に対するテストを `test/` 配下に置き、vitest で実行します。

```bash
pnpm test        # 全テストを実行する
pnpm test:watch  # ウォッチ実行
pnpm test:all    # Agent 設定の同期検査、functions ロックの検査、ルート、functions の全テスト
```

GitHub へプッシュすると、`.github/workflows/test.yml` が同じ `pnpm test:all` を実行します（`workflow_dispatch` で手動実行も可能）。テストはいずれも外部 API へ接続しないため、CI 側にシークレット（`.env`）の設定は不要です。対象範囲とフィクスチャの追加手順は [test/README.md](test/README.md) を参照してください。

### 下描き用の3Dデータの確認

画像生成の下描きに使う部屋と人形のデータ（`assets/blockout/`）は、ブラウザで確認できます。

```bash
pnpm viewer
```

表示された URL を開き、「部屋」と「キャラクター」をタブで切り替えます。部屋は、ドラッグ・ホイール・十字キーでカメラを動かせます。起動したまま JSON を書き換えると、画面に反映されます。データの書き方は [assets/blockout/README.md](assets/blockout/README.md) を参照してください。

碧衣は、小夜モードの一部の画像でこのデータを使います（[3Dの下描き](#3dの下描きローカル処理)）。人形のデータや描画の処理を変えると、その画像にも影響します。

### 開発エージェント設定

Claude Code と Codex が共有する開発・レビュー規則は [AGENTS.md](AGENTS.md) を入口とし、詳細を [`docs/agent/`](docs/agent/) に分けています。共有開発 Skill は `.agents/skills/` が編集元です。`.claude/skills/` 側の生成物を直接編集せず、次のコマンドで同期・検査してください。

```bash
pnpm agent-config:sync   # 共有 Skill を Claude Code 向けに反映
pnpm agent-config:check  # 正本と生成物の不一致を検出
```

`.agents/skills/` には、サードパーティの Skill（`natural-japanese` と `yomiyasu`）も置いています。版は `skills-lock.json` に記録し、ファイルは直接編集しません。導入と更新の手順は [開発ガイド](docs/agent/development.md#サードパーティの-skill-の導入と更新) を参照してください。

## 4. アクティビティ駆動フレームワークについて

碧衣の設計は、以下の2層で捉えると理解しやすくなります。

| レイヤー | 呼称 | 説明 |
|---|---|---|
| 上位（運用目的） | 登山アシスタント AI | 登山計画・登山中・下山後のサポートを通じて、ユーザーの山行体験を支える |
| 下位（根本の設計思想） | アクティビティ駆動フレームワーク | ユーザーのスケジュールや行動履歴といった「アクティビティ情報」を収集・解析し、それに基づいてアクションを行う仕組み |

このセクションでは、下位レイヤーである「アクティビティ駆動フレームワーク（Activity-Driven Framework）」について説明します。

### 名称の意図

| 用語 | 意味するところ |
|---|---|
| アクティビティ | YAMAP の活動記録に限らず、外出先から送るチェックインの記録、Google カレンダーの予定、Todoist のタスクなど「人間の活動全般」を対象に含めることを表す |
| 駆動（Driven） | 受け身のチャットボットではなく、一日の時間軸やイベントの発生（登山開始・下山など）をトリガーに自律的に動作することを表す |
| フレームワーク | データ収集 → 解析 → 出力（テキスト・画像）という一連のプロセスを、単一機能ではなく統合された「仕組み」として備えていることを表す |

### 特徴

- 複数のサードパーティサービス（Google Calendar / Todoist / YAMAP / OpenWeatherMap など）と、LINE で送るチェックインの記録を横断的に集約する
- 集約した情報を、人格（ペルソナ）を持ったエージェントが解釈し、メッセージ・画像として還元する
- Firestore を用いてモード間で情報を引き継ぎ、前日の夜から翌朝への日跨ぎ引き継ぎ（`night_handover`）を含め、ユーザーの移動距離や予定の性質から「明日の重要度」を判定するなど、生活に密着した動的なコンテキスト解析を行う
- 上記のプロセス全体を、自律的なプロンプトフローとして実行する

## 5. ファイル構成について

変更したい内容から編集先を探すときは、開発ガイドの[変更内容ごとの編集先](docs/agent/development.md#変更内容ごとの編集先)を参照してください。

```
lineai_aoi_profiles/
├── AGENTS.md              # 開発・レビューの共通常時指示
├── CLAUDE.md              # Claude Code のモード切り替え定義
├── README.md              # 本ファイル
├── aoi.md                 # 碧衣のプロファイル定義
├── package.json           # pnpm パッケージ管理（ルート）
├── skills-lock.json       # サードパーティの Skill の配布元と版の記録（npx skills が書く）
├── THIRD_PARTY_NOTICES.md # サードパーティの Skill のライセンス表記
├── .nvmrc                 # Node.js のバージョン正本（CI とクラウド環境のセットアップが参照）
├── deploy.sh              # EC2 のチェックアウト更新と pnpm 依存関係のインストール
├── send_daily_line.sh     # 碧衣の送信処理を実行するスクリプト
├── prepare_interactive_run.sh # 対話起動（run_aoi_daily / run_aoi_scribe / run_aoi_weekly）の開始前処理
├── refresh_tmp.sh         # tmp/ ディレクトリのクリーンアップスクリプト
├── modes/                 # モード別設定（morning / noon / night / up_mountain / stay_mountain / off_mountain / scribe / talk / weekly）
├── assets/                # 画像素材・生成ガイドライン（画像／山行構図／SNS投稿画像／結星の投影画像と動画）・下描き用の3Dデータ
│   ├── image_guideline*.md      # 画像生成ガイドライン（本体・山行構図・記述例集）
│   ├── scribe_image_guideline.md # 綴葉のレポート画像
│   ├── weekly_image_guideline.md # 結星の投影画像
│   ├── weekly_video_guideline.md # 結星の投影画像から作る動画
│   ├── images/            # 生成時に添付する参考画像・設定資料
│   ├── blockout/          # 下描き用の3Dデータ（人形と、部屋の見本）
│   ├── misc/              # ロゴなど、碧衣の手順からは参照しない素材
│   └── archives/          # 旧版のガイドラインと素材（履歴の保管用。現行の手順からは参照しない）
├── src/                   # 各スキルの処理実装
│   ├── blockout/          # 下描き用の3Dデータの検証と描画（viewer/ と PNG 出力の CLI で共用）
│   ├── checkin/           # チェックイン記録（checkin_logs）の取得と、位置情報へのテキスト・写真の紐づけ
│   ├── cloudinary/        # Cloudinary 画像・動画・音声アップロード
│   ├── codex/             # Codex CLI による生成物レビュー（画像プロンプト・SNS本文）と、生成した画像の評価
│   ├── firebase/          # Firebase / Firestore アクセス
│   ├── gemini/            # Google Gemini 動画生成
│   ├── geo/               # 点描画で描く座標の選択・集約（ローカル計算）
│   ├── google_calendar/   # Google Calendar 予定取得・OAuth認証
│   ├── google_drive/      # Google Drive ファイルダウンロード・OAuth認証
│   ├── google_map/        # Google Maps API（ジオコーディング）
│   ├── image/             # 画像へのQRコード埋め込み・緯度経度の点描画・動画の先頭と末尾のフレーム作成（ローカル画像処理）
│   ├── line/              # LINE メッセージ送信・画像ダウンロード
│   ├── openai/            # OpenAI GPT 画像生成
│   ├── openweather/       # OpenWeatherMap 天気予報取得
│   ├── todoist/           # Todoist タスク操作
│   ├── twitter/           # Twitter（X）への投稿（綴葉の代筆投稿）
│   ├── util/              # 汎用ユーティリティ（資格情報の読み込み・画像ダウンロード・秘密でない環境変数の読み取り等）
│   └── yamap/             # YAMAP 計画書・活動記録の取得（埋め込み JSON のパース）
├── viewer/                # 下描き用の3Dデータをブラウザで確認する画面（pnpm viewer）
├── test/                  # ルート src/・scripts/・viewer/ とシェルスクリプトに対する vitest のテスト（詳細は test/README.md）
├── scripts/
│   ├── sync-agent-config.mjs     # 共有開発 Skill の同期・差分検査
│   ├── check-functions-lock.mjs  # functions/package-lock.json の健全性検査
│   ├── regenerate-functions-lock.mjs # functions/package-lock.json の安全な再生成
│   └── regenerate-functions-lock.d.mts # 上記が export する判断ロジックの型宣言（テスト用）
├── docs/
│   └── agent/             # 開発・Git運用・レビューのツール非依存な詳細規則
│       ├── development.md
│       ├── git-workflow.md
│       └── review-policy.md
├── tmp/                   # 一時ファイル置き場（画像・音声など）
├── muse/                  # 外部の AI エージェント「Muse」との連携
│   ├── README.md          # 運用者向けの説明（全体像・準備・動作の確認・止め方）
│   └── instructions.md    # Muse が読む手順書（情報の選び方・送る形式）
├── functions/             # Google Cloud Functions コード
│   └── src/
│       ├── index.ts             # Cloud Functions エントリポイント
│       ├── firebase/            # notes の type のうち受信側で扱う値（説明の正本はルートの src/firebase/noteTypes.ts）
│       ├── lib/                 # Cloud Functions 共通処理（署名検証・送信者の確認・受信画像の保存など）
│       ├── receiveLineMessage/  # LINE Webhook 受信・Firestore 保存・受信画像の Cloudinary 保存・登山/下山/呼びかけトリガー
│       ├── receiveCheckinMessage/ # チェックイン用アカウント（地写）の Webhook 受信・checkin_logs への保存
│       └── receiveMuseMessage/  # Muse が集めた情報の受信・muse_messages への保存
├── .github/
│   └── workflows/
│       └── test.yml      # プッシュ時に pnpm test:all を実行する GitHub Actions（Node.js は .nvmrc に従う）
├── .agents/
│   └── skills/            # Claude Code / Codex 共有の開発 Skill 正本と、サードパーティの Skill
│       ├── dev_ship_change/
│       ├── dev_apply_pr_review/
│       ├── dev_apply_todoist_request/
│       ├── dev_handle_renovate_pr/
│       ├── dev_bundle_renovate_prs/
│       ├── natural-japanese/  # サードパーティの Skill（LINE の本文を送る前の確認に使う）
│       └── yomiyasu/          # サードパーティの Skill（X の投稿本文の codex レビューに使う）
├── .codex/
│   └── setup.sh           # Codex cloud セッション用の Node.js・依存関係セットアップ
├── .cursor/
│   └── BUGBOT.md          # Bugbot 固有の薄い入口
├── .vscode/
│   └── settings.json      # エディタ共有設定（package.json の依存からの自動インポートを止め、tsserver のクラッシュを避ける）
├── .coderabbit.yaml       # CodeRabbit 固有の薄い入口
└── .claude/
    ├── hooks/             # Claude Code のフック
    │   └── session-start.sh      # クラウドセッション開始時に .nvmrc の Node.js を用意し pnpm install を実行
    ├── rules/             # 常時適用ルール（aoi.md から @import で参照される）
    │   ├── aoi_character.md    # エージェントの指針・伴侶の妖精ルリ
    │   ├── aoi_user_profile.md # ユーザーに関する基本情報
    │   ├── aoi_messaging.md    # 個人宛・家族グループ宛のメッセージ作法
    │   └── aoi_constraints.md  # 注意事項（口調など）
    ├── docs/              # 碧衣向け補助ドキュメント（スキーマ・退避運用・モード横断の判断手順）
    │   ├── blockout_guide.md         # 3Dの下描きの作り方・プロンプトの書き方・写り込みの確認
    │   ├── bus_schedule_check.md     # 登山予定で使うバスの便の照合（運休・減便・時刻変更の確認）
    │   ├── codex_review.md           # codex レビューの依頼文の組み立てと指摘の反映、生成した画像の評価の作法
    │   ├── image_log_schema.md       # image_logs（画像生成ログ）のスキーマ・モード別の値
    │   ├── image_feedback_schema.md  # image_feedback（画像フィードバック）のスキーマ・パース仕様
    │   ├── line_send_fallback.md     # LINE 送信失敗時の Firestore 退避
    │   ├── long_sleep_execution.md   # 長時間 sleep の実行方法
    │   ├── message_proofreading.md   # LINE の本文を送る前の確認
    │   ├── mountain_forecast_point.md # 登山予定の予報地点の決め方と、forecast_point によるモード間の引き継ぎ
    │   ├── mountain_notice_guide.md  # 山行連絡モード（門灯・継灯・帰灯）と望の山行判定の共通手順
    │   ├── muse_message_guide.md     # Muse からの知らせ（muse_messages）の読み方
    │   ├── night_image_theme.md      # 小夜モードの画像テーマ抽選
    │   └── yamap_activity_guide.md   # YAMAP 活動記録レポートの重点チェックガイド
    └── skills/            # Claude 専用 Skill と共有正本からの生成物
```

## 6. 実行モードについて

碧衣は、日次の定期モード、週次モード（結星）、登山・創作に関する特別モードを持ちます。各モードの詳細手順は `modes/*.md` に記載されています。

| モード名 | 入力トリガー形式 | 主な役割 |
|---|---|---|
| 暁（あかつき） | `daily message (暁): YYYY-MM-DD` | 前日の振り返り（`night_handover`。月曜は結星の `weekly_handover` も踏まえる）、朝の予定確認、タスク整理、天気予報の取得、一日の出発を導く |
| 望（のぞみ） | `daily message (望): YYYY-MM-DD` | 近日の登山計画や下山記録を踏まえ、昼の状況に合う短い言葉を届ける |
| 小夜（さよ） | `daily message (小夜): YYYY-MM-DD` | 一日の振り返り、完了タスク、行動記録をもとに夜の報告と画像を生成し、綴葉の `scribe_handover` がある場合はそれを「登山レポートへの想い」の素材にする（レポート自体は再読しない）。翌朝の暁へ `night_handover` で引き継ぐ（週明けの結星も7日分を読む）。画像を生成した場合は構図・情景を `image_logs` に1件記録する |
| 門灯（もんとう） | LINE `登山開始...` → `up_mountain` | 入山直前に家族LINEグループへ登山開始を通知し、Firestore に `type: up_mountain` の記録を残す。今日の計画を確認できない・対象の計画を1本に絞れない場合は、家族へは送らず、本人に確認だけを送る（何本目かを添えて「登山開始」から送り直してもらう） |
| 継灯（けいとう） | LINE `山小屋...` → `stay_mountain` | 宿泊を伴う山行でその日の宿泊地（山小屋）に到着した際、家族LINEグループへその日の行動終了を通知し、Firestore に `type: stay_mountain` の記録を残す。まだ下山はしておらず翌日も山行が続く。ユーザー個人への送信・画像生成は行わない（この日の画像は小夜モードが通常どおり生成する） |
| 帰灯（きとう） | LINE `下山...` / `無事下山...` → `off_mountain` | 下山直後に山行を振り返り、画像をユーザーと家族グループへ送り、家族向け下山報告とユーザー向け報告を送信する。送信画像は `image_logs` に1件記録する |
| 綴葉（つづりは） | `run_aoi_scribe`（手動起動） | ユーザーが綴った YAMAP 登山レポートを碧衣が読み解き、登山日の Firestore 記録（ユーザーの言葉・写真、門灯／継灯／帰灯の申し送り）を補助材料に加えたうえで、SNS（Twitter/X）へ**代筆投稿**する。投稿に添えるレポート画像には、レポートURLのQRコードを後付けで埋め込む。`run_aoi_scribe` スキル経由の手動起動のみで、自動トリガーはない。同日の小夜モードの前に実行する想定で、碧衣→ユーザー視点の感想を `scribe_handover` として小夜へ引き継ぐ（小夜モードが担っていたYAMAPレポート読解は本モードへ移設） |
| 響（ひびき） | LINE `碧衣...` → `talk` | ユーザーがLINEで「碧衣」と呼びかけた際に、その内容へ応答する対話モード。画像生成・家族への連絡・天気の確認・碧衣自身への質問・雑談を扱う。Webhook が保存した `line_text` のドキュメントIDと投稿日を受け取り、その1件だけを主題とする。同じ日に何度でも実行され、run_logs による当日実行済みのスキップや時間帯による自動判定の対象ではない。画像を生成した場合は `image_logs` に `mode: talk` で1件記録する |
| 結星（ゆいぼし） | 月曜 00:00〜04:59 → `weekly` / `run_aoi_weekly`（手動起動） | 前週（月〜日）7日分の `night_handover` を振り返り、その週の「今日の一枚」（`image_logs`）から最大3枚を選んで、プラネタリウム装置「天縫（あまぬい）」が中央に主役の星座を、周辺に思い出のホログラムを投影する画像を生成し、その星座が描き出されていく10秒の動画とともに、ユーザー個人へ届ける週次モード（表示順: 動画 → 画像 → 本文）。動画を得られなかった週は、画像と本文だけを届ける。画像を得られなかった週は、投影できなかった旨と映すはずだった思い出をテキストだけで届ける。同じ月曜の朝の暁へ `weekly_handover` で引き継ぐ |

`send_daily_line.sh` は `morning` / `noon` / `night` / `up_mountain` / `stay_mountain` / `off_mountain` / `talk` / `weekly` の各モードを受け取り、対応するトリガーキーで碧衣を起動します。`talk`（響）だけは応答対象を特定する必要があるため、`send_daily_line.sh talk <対象ドキュメントID> <投稿日(YYYY-MM-DD)>` の形式で追加の引数を取り、いずれかが欠けている・書式が不正な場合は碧衣を起動せずに終了します（別のメッセージを代用して応答しないため）。`morning` / `noon` / `night` / `weekly` については実行前に Firestore の `run_logs` コレクションを確認し、当日分が実行済みの場合はスキップします（二重送信防止）。登山開始・山小屋到着・下山の即時連絡と、「碧衣」で始まる呼びかけは、LINE Webhook を受けた Cloud Functions が AWS SSM 経由で EC2 上の `send_daily_line.sh` を該当モード付きで起動します（呼びかけの場合は、保存した `line_text` のドキュメントIDと投稿日も渡します）。

`scribe`（綴葉）モードは `send_daily_line.sh` の対象外で、自動トリガーを持ちません。実行は `run_aoi_scribe` スキル（対話モードでの手動起動）経由のみです。

`weekly`（結星）モードは、日曜の小夜の申し送りと「今日の一枚」までを振り返りに含めるため、**月曜 00:00〜04:59（JST）に限って**起動します。`send_daily_line.sh weekly`（ヘッドレス実行）と `run_aoi_weekly` スキル（対話モードでの手動起動）のどちらも、この時間帯の外では碧衣を起動せずに中断し（判定は `src/firebase/check_weekly_window.ts`）、同じ日付の `run_logs` がある場合も実行済みとしてスキップします。曜日を月曜に限るため、`run_logs` の確認は同じ日付だけで週1回に収まります。`run_aoi_daily` の時間帯判定には含めません。

対話モードでの起動には `run_aoi_daily` スキルを使用します。スキルは現在の日本標準時（JST）からモードを自動判定し、`aoi.md` の該当フローを現在のセッション内で実行します。綴葉（`scribe`）モードは時間帯自動判定の対象外のため、専用の `run_aoi_scribe` スキル（モードは `scribe` 固定）で手動起動します。結星（`weekly`）モードも同様に、専用の `run_aoi_weekly` スキル（モードは `weekly` 固定）で手動起動します。

3つの対話起動は、いずれも「対象・中断条件 → 作業領域の準備 → 本体 → 完了記録」の順に進みます。最初の2段は開始前処理 `prepare_interactive_run.sh <daily|scribe|weekly>` がまとめて行い、日次は時間帯からのモード判定、結星は実行時間帯と `run_logs` の確認を済ませてから、`tmp/` を掃除します（綴葉は中断条件を持たず、作業領域の準備だけを行います）。掃除より前の段で中断した場合は `tmp/` に触れません。掃除そのものに失敗した場合を含め、中断したときは本体と完了記録に進みません。

## 7. 連携しているサービスについて

外部サービスへのアクセスは、Fetch MCP Server を除きすべて Claude スキルを通じて行います。

### LINE Messaging API

| 項目 | 内容 |
|------|------|
| サービス名 | LINE Messaging API |
| 役割 | 碧衣からユーザーまたは家族グループへのメッセージ・画像・動画・音声送信、ユーザーから受信したテキスト・画像の Webhook 取り込み、および画像ダウンロードを担う |
| サービスURL | https://developers.line.biz/ja/services/messaging-api/ |
| スキル | `send_line_text` / `send_line_image` / `send_line_video` / `send_line_audio` / `download_line_image` |
| 送信仕様 | Push Message の `messages` に最大5件まで同梱可能。[`send_line_image`](.claude/skills/send_line_image/SKILL.md) / [`send_line_audio`](.claude/skills/send_line_audio/SKILL.md) はメディア→テキストの順で、[`send_line_video`](.claude/skills/send_line_video/SKILL.md) は動画→画像→テキストの順で、**1リクエスト**にまとめて送信。[`send_line_text`](.claude/skills/send_line_text/SKILL.md) はテキスト単独送信用 |
| 送信先指定 | `send_line_*` は `--destination user\|group\|both` に対応。`group` / `both` では `LINE_DESTINATION_GROUP_ID` を使用 |
| 送信結果 | `send_line_*` の CLI は宛先ごとの結果（`sent` / `failed` / `unknown` / `not_attempted`）を1行の JSON で返す。LINE の 4xx 応答と接続前のネットワークエラーは失敗、5xx 応答と接続後に切れたものは結果不明とする。判定と再試行の条件は [aoi_constraints.md](.claude/rules/aoi_constraints.md) の「送信結果の判定」を正とする |
| 送信失敗時 | 最後まで失敗した宛先の分だけ、[LINE 送信失敗時の Firestore 退避](.claude/docs/line_send_fallback.md) に従い `put_firestore_doc` で `type: line_undelivered` に退避する。結果不明の宛先は再送も退避もしない |
| 画像取得の期限 | 受け取った画像は、Webhook が受信時に Cloudinary へ非公開（`authenticated`）で保存する（チェックイン用アカウントの画像も同じ。取得時は `--channel checkin` を付ける）。[`download_line_image`](.claude/skills/download_line_image/SKILL.md) はまず Cloudinary から取得し、無ければ LINE から取得する。`notes` の `line_image` に残るのはメッセージIDだけで、Cloudinary 上の名前はメッセージIDから決まる。Cloudinary に無い画像（保存の仕組みより前に届いたもの・保存に失敗したもの）は LINE 側の保存期間内しか取得できず、期間を過ぎた過去日の画像は取得できない。登山日から日を置いて動く綴葉モードはこれを前提とし、写真から読み取った内容は帰灯・継灯モードの記録に言葉として残す |

### Google Calendar API

| 項目 | 内容 |
|------|------|
| サービス名 | Google Calendar API |
| 役割 | ユーザーのスケジュールを読み込み、メッセージ構築のための情報収集の中核を担う |
| サービスURL | https://developers.google.com/workspace/calendar/api/guides/overview?hl=ja/ |
| スキル | `get_google_calendar_events` → [SKILL.md](.claude/skills/get_google_calendar_events/SKILL.md) |

### Google Drive API

| 項目 | 内容 |
|------|------|
| サービス名 | Google Drive API |
| 役割 | Google Calendar の予定に添付されたファイルを取得する |
| サービスURL | https://developers.google.com/workspace/drive/api/guides/overview?hl=ja |
| スキル | `download_google_drive_file` → [SKILL.md](.claude/skills/download_google_drive_file/SKILL.md) |
| 備考 | **現在、このスキルを呼ぶフローはプロファイル側に存在しない。**小夜モードがカレンダーに添付された YAMAP 活動記録カードを解析していた頃の名残りで、カードを受け取るのが帰灯モード（LINE 経由）のみとなったことで参照元が無くなった。スキル（`.claude/skills/download_google_drive_file/`）と実装（`src/google_drive/`）は、カレンダー添付を読む必要が再び生じたときのために残している |

### Todoist API

| 項目 | 内容 |
|------|------|
| サービス名 | Todoist API |
| 役割 | ユーザーの TODO タスクの読み込み・作成・コメント取得を担う |
| サービスURL | https://developer.todoist.com/api/v1/ |
| スキル | `get_todoist_tasks` / `get_todoist_completed_tasks` / `get_todoist_task` / `get_todoist_comments` / `put_todoist_task` / `download_todoist_attachment` |
| コメント運用 | コメントは「碧衣宛」と「開発上の対応方針（`【対応方針】` または `[対応方針]` で始まる）」の2系統。[`get_todoist_comments`](.claude/skills/get_todoist_comments/SKILL.md) は既定で後者を除外し、除外件数のみ `excludedPolicyComments` として返す。方針を読むのは開発用スキル [`dev_apply_todoist_request`](.claude/skills/dev_apply_todoist_request/SKILL.md) のみ |

### Google Maps API

| 項目 | 内容 |
|------|------|
| サービス名 | Google Maps API |
| 役割 | 住所・地点名を座標に変換するジオコーディングを担う。`get_openweather_forecast` スキル内で内部的に使用される |
| サービスURL | https://developers.google.com/maps?hl=ja |
| 実装 | `src/google_map/geocode.ts`（スキルから直接呼び出し） |

### OpenWeatherMap API

| 項目 | 内容 |
|------|------|
| サービス名 | OpenWeatherMap API |
| 役割 | 地点名・住所から天気予報を取得し、メッセージ構築のための情報収集を担う |
| サービスURL | https://openweathermap.org/api |
| スキル | `get_openweather_forecast` → [SKILL.md](.claude/skills/get_openweather_forecast/SKILL.md) |

### チェックイン記録（LINE・地写）

| 項目 | 内容 |
|------|------|
| サービス名 | LINE Messaging API（チェックイン用の LINE 公式アカウント。碧衣の世界観の上では観測ドローン「地写」） |
| 役割 | ユーザーが外出先から送った位置情報・写真・テキストを行動履歴として読み込み、メッセージ構築のための情報収集を担う。暁（前日の振り返りのフォールバック）・望・小夜・帰灯・継灯・響の各モードが参照する |
| 受信 | `functions/src/receiveCheckinMessage/` が Webhook を受け、1メッセージ=1ドキュメントで Firestore の `checkin_logs` へ保存する。画像は Cloudinary へ非公開で保存する（[functions/README.md](functions/README.md)） |
| スキル | `get_checkins` → [SKILL.md](.claude/skills/get_checkins/SKILL.md)。写真は `download_line_image` に `--channel checkin` を付けて取得する |
| 紐づけ | 位置情報1件を1件のチェックインとし、位置情報への引用返信のテキストは引用元へ、それ以外は直前の位置情報から10分以内に届いたテキスト・写真をその位置情報へ紐づける。受信時ではなく読み出し時に行う（`src/checkin/get_checkins.ts`）。10分の目安は、実データを見て見直す（[issue #247](https://github.com/yoichi-kaneko/lineai_aoi_profiles/issues/247)） |

### Muse（外部のパーソナル AI エージェント）

| 項目 | 内容 |
|------|------|
| サービス名 | Muse（Meta） |
| 役割 | 運行情報・予約・期限など、ユーザーに役立ちそうな情報を集め、1日2回まで碧衣へ届ける。暁（朝の枠）と小夜（夕の枠）が、指示ではなく参考情報として読む |
| 受信 | `functions/src/receiveMuseMessage/` が Bearer トークンを照合し、Firestore の `muse_messages` へ保存する。碧衣は起動しない（[functions/README.md](functions/README.md)） |
| 読み方 | [muse_message_guide.md](.claude/docs/muse_message_guide.md)（取得は `get_firestore_docs` に `--collection muse_messages` を付ける） |
| 準備・運用 | [muse/README.md](muse/README.md)。Muse が読む手順書は [muse/instructions.md](muse/instructions.md) |

### 位置情報の点描画（ローカル処理・先行実装）

| 項目 | 内容 |
|------|------|
| 役割 | 緯度経度の配列（最大12件）から、640×640px の黒背景に白い点を描いた PNG を生成する。結星（weekly）モードで、一週間の訪問先の座標図を作ることを想定した描画部品 |
| 外部サービス | なし。Webメルカトル投影による座標変換と、SVG から `sharp` による PNG 化をローカルで行い、Google Maps などの API にはアクセスしない |
| スキル | `plot_locations` → [SKILL.md](.claude/skills/plot_locations/SKILL.md) |
| 実装 | `src/image/plot_locations.ts`（入力 JSON のパスと、`tmp/` 配下の出力 PNG のパスを引数に取り、保存パスのみを標準出力へ返す） |
| 利用状況 | **スキルと描画機能を先行して実装したもので、現在これを呼ぶモード・フローはプロファイル側に存在しない**。結星モードは座標図を使わずに実装を進めており、Swarm を置き換える LINE ベースのチェックイン記録（[issue #247](https://github.com/yoichi-kaneko/lineai_aoi_profiles/issues/247)）の座標で結星の座標図を作る段階（同 issue の手順4）で、再利用する見込み |
| 入力座標 | Swarm（Foursquare）の API から取得したデータを使って生成した画像は、Foursquare の規約上保持できないため、Swarm のチェックイン座標は渡さない（規約確認の記録は [issue #213](https://github.com/yoichi-kaneko/lineai_aoi_profiles/issues/213)）。動作確認は `test/fixtures/image/plot_locations/` の架空の座標で行う |
| 既知の課題 | 全点を単一の縮尺で収めるため、遠方の地点が混じると近場の点が密集して重なる。描く点の絞り込みと重なる点のまとめは、次節の「描画する座標の選択・集約」で扱う |

### 描画する座標の選択・集約（ローカル処理・先行実装）

| 項目 | 内容 |
|------|------|
| 役割 | 一週間分の訪問地点のような多数の緯度経度（最大1,000件）から、点描画で描く点を最大12点に絞り込む。候補が12件を超える週や、東京の生活圏と遠征先が混在して点が重なる週を扱う、結星（weekly）モードの座標図向けの部品。出力は `plot_locations` の入力へそのまま渡せる |
| 外部サービス | なし。距離計算・集約・評価をすべてローカルで行い、Google Maps などの API にはアクセスしない |
| スキル | `select_locations` → [SKILL.md](.claude/skills/select_locations/SKILL.md) |
| 実装 | `src/geo/`（入力 JSON のパスと、`tmp/` 配下の出力 JSON のパスを引数に取り、採用方式・評価値・件数の要約を標準出力へ返す。要約には座標を含めない） |
| アルゴリズム | ③ **集合化**（第一候補）: 代表地点どうしが最も近い集合を統合し、12点以下かつ描画後に点が重ならなくなるまで続ける。代表は重心に最も近い実在の地点。② **中心近傍選択**（第二候補）: `--center` で指定した座標（省略時は地点の最も集まる実在の地点）を中心に、半径30km以内から近い順に最大12点を選ぶ。**両方式を毎回計算し**、`plot_locations` と同じ自動フィットで描いたときの見た目（代表性・細かさ・重なり）で評価して、② が ③ を一定以上上回った場合だけ ② を採用する。判定の詳細は SKILL.md を参照 |
| 利用状況 | **スキルと選択・集約のアルゴリズムを先行して実装したもので、現在これを呼ぶモード・フローはプロファイル側に存在しない**。`plot_locations` と同じく、LINE ベースのチェックイン記録（[issue #247](https://github.com/yoichi-kaneko/lineai_aoi_profiles/issues/247)）の座標で結星の座標図を作る段階（同 issue の手順4）で、再利用する見込み |
| 入力座標 | `plot_locations` と同じ理由で、Swarm のチェックイン座標は渡さない。動作確認は `test/fixtures/geo/select_locations/` の架空の座標で行う。設計の検討事項は [issue #218](https://github.com/yoichi-kaneko/lineai_aoi_profiles/issues/218) に残している |
| 既知の課題 | 全地点を同じ縮尺の1枚に収める限り、東京と遠征先の両方を細部まで描くことはできない（③ は細部をまとめ、② は範囲外の地域を描かない） |

### 3Dの下描き（ローカル処理）

| 項目 | 内容 |
|------|------|
| 役割 | 部屋・カメラ・人形を書いた場面の JSON から、簡単な立体で組んだ下描きの PNG（1536×1024px）を描く。画像生成の参考画像に足し、家具と人物の配置や遠近が崩れるのを防ぐ |
| 外部サービス | なし。描画はすべてローカルで行う |
| スキル | `render_blockout` → [SKILL.md](.claude/skills/render_blockout/SKILL.md) |
| 実装 | `src/blockout/`（描画）、`assets/blockout/`（人形のデータと、部屋の見本。書き方は [README](assets/blockout/README.md)） |
| 使う場面 | 小夜モードで、カウンターや席の並ぶ長い卓が、画面の手前から奥へ伸びる屋内を描く日だけ。条件は [image_guideline.md](assets/image_guideline.md) セクション8③、手順は [blockout_guide.md](.claude/docs/blockout_guide.md) を正とする |
| 写り込みの確認 | 下描きから採るのはカメラ・配置・遠近と人物の向きだけとし、生成後に、下描きの色や形まで画像に出ていないかを碧衣が見比べる。見つけたら画像はそのまま届け、Todoist へ報告する |
| 記録 | 使ったか・諦めたか・写り込みを `image_logs` に、部屋と場面の JSON を `blockout_drafts` に残す |

### YAMAP

| 項目 | 内容 |
|------|------|
| サービス名 | YAMAP |
| 役割 | ユーザーの登山計画・活動記録を読み込み、メッセージ構築のための情報収集を担う |
| サービスURL | https://yamap.com/ |
| スキル | `fetch_yamap_plan`（山行計画ページの埋め込み計画データを取得）／`fetch_yamap_activity`（活動記録ページの埋め込み記録データを取得。本文・活動データ・チェックポイントを整形して返す。[ガイド](.claude/docs/yamap_activity_guide.md)） |

### バス時刻検索・バス停検索

| 項目 | 内容 |
|------|------|
| サービス名 | バス時刻検索／バス停検索 |
| 役割 | 登山予定で使う路線バスの便が、当日の時刻表にあるかを確かめる。暁が5日後、小夜が翌日の便を照合する |
| サービスURL | https://bustime.jp/ ／ https://buste.in/ |
| 手順 | [bus_schedule_check.md](.claude/docs/bus_schedule_check.md)（専用のスキルは無く、`curl` でページを取得する） |
| 備考 | 元のデータは、バス会社などが公開する標準的なバス情報フォーマット（GTFS-JP）。公開していない会社は収録されないため、公式サイトの告知で補う |

### Firebase / Firestore

| 項目 | 内容 |
|------|------|
| サービス名 | Firebase / Firestore |
| 役割 | ユーザーから碧衣へのメモ・LINEメッセージ、モード間の引き継ぎ記録を保存・取得するデータストアとして機能する。Cloud Functions 経由での書き込みと、スキルを通じた読み書きを行う |
| サービスURL | https://firebase.google.com/docs/firestore?hl=ja |
| スキル | `get_firestore_docs` / `put_firestore_doc` / `review_image_feedback`（画像フィードバックの定期レビュー） |
| `type` 定義 | `notes` コレクションの `type` は `src/firebase/noteTypes.ts` の `NOTE_TYPE` を正とする（日跨ぎ引き継ぎは `night_handover`）。専用コレクション（`image_logs` 等）の `type` はコレクション内識別用の別系統 |
| `date` の表現 | 各コレクションの `date` は、記録の対象となる JST の暦日を表す（登録した時刻は `createdAt`）。Webhook と CLI（`put_firestore_doc` / `src/firebase/put_log.ts`）は、JST の年月日を UTC 00:00 で表した値を書き込む。読み取り（`get_firestore_docs` / `src/firebase/has_log.ts`）は JST の1日分の範囲で照合するため、CLI が実行環境のローカル午前0時で書いた過去の値（東京の環境なら JST 00:00）も同じ暦日として拾う。変換は `src/firebase/calendarDate.ts` に集約し、実行環境のタイムゾーンに依存しない |
| 取得仕様 | `get_firestore_docs` は `dateFrom` / `dateTo` による日付範囲指定で取得する。`--collection` オプションで `notes` 以外の専用コレクションも読み書きできる（デフォルトは `notes`で後方互換。`notes` 以外は `NOTE_TYPE` 検証をバイパス） |
| 絞り込み | `get_firestore_docs` の `--type "line_text,line_image"`（繰り返し指定も可）で `type` を絞り込める。数日以上の範囲を取得すると長文の引き継ぎ記録でレスポンスが大きくなるため、使う `type` が決まっている処理では絞って取得する。 |
| Cloud Functions | `functions/src/receiveLineMessage/`（LINE Webhook 受信 → Firestore 保存 → 画像は Cloudinary へ非公開で保存 → 必要に応じて EC2 コマンド実行）、`functions/src/receiveCheckinMessage/`（チェックイン用アカウントの Webhook 受信 → `checkin_logs` へ保存 → 画像は Cloudinary へ非公開で保存）、`functions/src/receiveMuseMessage/`（Muse が集めた情報の受信 → `muse_messages` へ保存） |
| LINE受信トリガー | ユーザーからの `登山開始` は `up_mountain`、`山小屋` は `stay_mountain`、`下山` / `無事下山` は `off_mountain` として扱い、Firestore 保存後に EC2 コマンドを実行する。`評価` / `傾向` で始まる返信は画像フィードバックとして `image_feedback` コレクションへ振り分け、`line_text` には保存せず EC2 トリガーも発火させない（[image_feedback_schema.md](.claude/docs/image_feedback_schema.md)）。 |
| `line_undelivered` | LINE Push 失敗時に碧衣発の送信予定本文（および必要ならメディア URL）を退避する type。詳細は [line_send_fallback.md](.claude/docs/line_send_fallback.md) |
| `forecast_point` | 予定から推定した登山予定の予報地点を、モード間で揃えるための type（`date` は入山予定日）。地点を迷って決めたモードが記録し、後続のモードが座標を再利用する。報告の素材にはしない。手順は [mountain_forecast_point.md](.claude/docs/mountain_forecast_point.md) |
| `run_logs` コレクション | `morning` / `noon` / `night` の各モード実行後に保存されるログ。`date`（Timestamp）・`mode`（string）・`createdAt`（Timestamp）の3フィールドを持つ。`send_daily_line.sh` 実行時に `src/firebase/has_log.ts` で参照し、当日分が存在する場合はスキップする（二重実行防止）。実行後は headless では `send_daily_line.sh` が `src/firebase/put_log.ts` を、対話モードでは `run_aoi_daily` スキルが同スクリプトを呼んで書き込む。綴葉（`scribe`）モードも `run_aoi_scribe` スキル完了時に記録するが、手動起動のため `send_daily_line.sh` の二重実行チェックの対象ではない。結星（`weekly`）モードは `send_daily_line.sh` と `run_aoi_weekly` スキルの両方で、実行前の確認と完了後の記録を行う。許可される `mode` 値は `src/firebase/runLogModes.ts` の `RUN_LOG_MODE` を正とする |
| `image_logs` コレクション | 小夜・帰灯・響モードが、画像を届けて申し送りを残した後に1枚=1ドキュメント記録する専用コレクション（`type: image_log`）。構図・情景の偏り検知の客観的土台で、日々の各モードのコンテキストには流入させず、`review_image_feedback`（柱C）と、その週の「今日の一枚」を選ぶ結星モードだけが参照する。**綴葉モードの SNS レポート画像と、結星モードの投影画像は対象外**（構図を固定するため記録すべき抽選軸が無く、改善の宛先も `assets/image_guideline.md` ではない）。形状は [image_log_schema.md](.claude/docs/image_log_schema.md) を正とする |
| `blockout_drafts` コレクション | 小夜モードが、3Dの下描きに使った部屋と場面の JSON を、画像1枚につき1ドキュメント保存する専用コレクション（`type` はその画像の `image_id`）。下描きを使っても画像が崩れたときに、同じ下描きを描き直して原因を調べるためのもので、碧衣の各モードは読まない。形状は [image_log_schema.md](.claude/docs/image_log_schema.md) を正とする |
| `image_feedback` コレクション | ユーザーが LINE 返信（`評価` / `傾向`）で寄せた画像フィードバックを `receiveLineMessage` Webhook が振り分けて保存する専用コレクション（`type: image_feedback`）。形状・パース仕様は [image_feedback_schema.md](.claude/docs/image_feedback_schema.md) を正とする |
| `checkin_logs` コレクション | チェックイン用の LINE 公式アカウント（地写）へ送った位置情報・テキスト・画像を、`receiveCheckinMessage` Webhook が1メッセージ=1ドキュメントで保存する専用コレクション（`type: location` / `text` / `image`）。`notes` には混ぜず、`get_checkins` スキルが位置情報ごとにまとめて読み出す。形状は [functions/README.md](functions/README.md) の「`checkin_logs` の形」を正とする |
| `muse_messages` コレクション | 外部の AI エージェント「Muse」が集めた参考情報を、`receiveMuseMessage` が1通=1ドキュメントで保存する専用コレクション（`type: morning` / `evening`）。日付と枠から決まる ID で、1日2回までに抑える。`notes` には混ぜず、暁と小夜だけが読む。形状は [functions/README.md](functions/README.md) の「`muse_messages` の形」を正とする |
| `image_feedback_reviews` コレクション | `review_image_feedback`（柱C）が1〜3週間サイクルのレビュー完了時に記録する区切りマーカー（`type: review_marker`）。`period_from` / `period_to` 等を保持し、次サイクルの起点（dateFrom = `period_to` の翌日）に使う。取得の上限はレビュー実施日の前日で、当日分は次サイクルで扱う。`period_to` は**レビュー実施日ではなく、評価が届いている連続区間の末尾**（実際に集計した末日は `analyzed_to` に別途記録する）。フィードバックは評価対象画像の日付で保存されるため、実施日で締めると未評価のまま閉じた区間へ後から評価を書いても拾えなくなる。**マーカーを記録するのは取得期間に `image_logs` があり、かつ `period_to` が前回から進んだ場合だけ**（ログ0件や締め切り据え置きでは記録しない）。次サイクルは、日付がマーカーの `analyzed_to` 以前で、かつ `reviewed_at`（取得を始めた時刻）より前に作られた評価・ログだけを既処理として見分けるため、マーカーを記録しない回はガイドライン修正と Todoist への登録を見送り、次サイクルへ持ち越す |

#### 画像生成フィードバック・サイクル（image_logs / image_feedback）

碧衣の画像生成（小夜・帰灯・響）を継続的に改善するため、次の3本柱で「生成ログの蓄積 → フィードバック収集 → 定期レビュー」を回します。いずれも専用コレクションに隔離し、日々のモードのコンテキストへは流入させません（混入すると小夜モードがフィードバック文を「ユーザーの言葉」として誤取込する副作用が出るため）。

1. **柱A：`image_logs`** — 画像を届けた後に構図・情景・衣装などを1件記録し、「似た構図が続いていないか」を主観でなく集計で測る客観的土台にする。記録の直前に、生成した画像を codex に見せて評価させ、プロンプトの段階で直した点が画像に表れたかと、空間の見え方も残す（[image_log_schema.md](.claude/docs/image_log_schema.md)）。
2. **柱B：`image_feedback`** — ユーザーが画像の届いたチャットへ `評価 <1-5> <コメント>` / `傾向 <コメント>` で返信すると、`receiveLineMessage` Webhook が振り分けて保存する。同じ日に複数枚を届けた日（響の個別生成と小夜の一枚など）は、碧衣が本文へ添えた識別子を使って `評価 #<画像ID> <1-5> <コメント>` と書くことで、その1枚を名指しできる。`#night` のような**モード名だけの略記**も使える（[image_feedback_schema.md](.claude/docs/image_feedback_schema.md)）。
3. **柱C：`review_image_feedback` スキル** — 1〜3週間サイクルでユーザーが手動起動。個別評価の集約と構図ログの偏り集計を行い、`assets/image_guideline.md`（核＝不変層／彩り＝可変層の2層構成）への修正案を human-in-the-loop で提示・反映する。ユーザーが依頼で指定した可変要素（`user_specified`）は定期生成の偏りと分けて集計し、指定に従った結果を惰性の偏りと取り違えない。プロンプトの外部レビュー（codex）で繰り返し採用された指摘はガイドラインへ、繰り返し不採用になった指摘は依頼文（`.claude/docs/codex_review.md`）へ取り込む修正案にする。採用した指摘が画像でも効いていたかを、生成した画像の評価で確かめてから取り込む。レビューの区切りは `image_feedback_reviews` に記録し、次サイクルの起点とする。区切り（`period_to`）はレビュー実施日ではなく**評価が届いている連続区間の末尾**に置き、未評価の区間を次サイクルへ持ち越す。取得と区切りはレビュー実施日の前日までとし、当日に後から届く画像と評価は次サイクルで扱う。

`image_id` は `{モード名}-{HHMM}` 形式で日付を含まないため単体では一意にならず、評価との突き合わせは **`(対象日, image_id)` の組**で行い、候補が0件・複数件のときは特定の1枚へ紐付けず「対象が曖昧な評価」として扱う。綴葉モードを実行した日（`scribe_handover` がある日）は、ログに残らないレポート画像が1枚届いているため、**宛先未指定の `評価` を曖昧扱い**にして小夜の一枚への誤帰属を防ぐ。

「安定した生成を維持したい」「ガイドラインに縛られず自由に生成したい」という相反する要望は、ガイドラインを**核（安定・変更は慎重）／彩り（意図的に多様化）**の2層に分けることで、別層の指摘として両立させます。


### AWS Systems Manager

| 項目 | 内容 |
|------|------|
| サービス名 | AWS Systems Manager |
| 役割 | Cloud Functions から EC2 上の処理を起動するため、SSM 経由でコマンドを送信する。`EC2_COMMAND_TEMPLATE` の `{MODE}` を `up_mountain` / `stay_mountain` / `off_mountain` / `talk` に置換して実行する。`talk`（響）では `{TARGET_DOC_ID}` / `{POSTED_DATE}` も置換し、応答対象のメッセージを EC2 側へ渡す |
| サービスURL | https://aws.amazon.com/systems-manager/ |
| 実装 | `functions/src/lib/execEc2Command.ts` |
| デプロイ関連 | `functions/deploy.sh` と `functions/README.md` に環境変数・Secrets・デプロイ手順を記載 |

### OpenAI ChatGPT API

| 項目 | 内容 |
|------|------|
| サービス名 | OpenAI ChatGPT API |
| 役割 | 碧衣のキャラクターに合わせた画像を生成する |
| サービスURL | https://platform.openai.com |
| スキル | `generate_gpt_image` → [SKILL.md](.claude/skills/generate_gpt_image/SKILL.md) |

### Google Gemini API（動画生成）

| 項目 | 内容 |
|------|------|
| サービス名 | Google Gemini API（Gemini Omni 1.2 Flash） |
| 役割 | 結星の投影画像から、天縫が星座を描き出していく10秒の動画（16:9・1280×720）を生成する。先頭のフレーム（投影前の画像）と末尾のフレーム（完成した画像）を渡し、その間の動きを作らせる |
| サービスURL | https://ai.google.dev |
| 実装 | `src/image/build_video_frames.ts`（先頭と末尾のフレームをローカルで作る）、`src/gemini/generate_video.ts`（動画を生成して `tmp/` へ保存する） |
| 作り方 | [結星の動画生成ガイドライン](assets/weekly_video_guideline.md) |
| 利用モード | 結星（[modes/weekly.md](modes/weekly.md) ステップ4-2）。動画を得られなくても、画像と本文は届ける |
| 時間の制限 | 生成は480秒で打ち切る。ヘッドレス実行では、モードの打ち切り（`AOI_RUN_DEADLINE_EPOCH_SEC`）までに900秒が残っていなければ、課金の前に止まる |
| 費用と上限 | 有料枠のキーが必要で、10秒の動画1本につき約0.7ドルかかる。プロジェクトの月額の上限に近づくと、429 で一時的に拒否されることがある。二重の課金を避けるため、CLI は自動で再試行しない。生成のあとの保存で失敗したときは、生成済みの動画の名前（Files API の `files/…`。約48時間で消える）をエラーに出す |

### OpenAI Codex CLI

| 項目 | 内容 |
|------|------|
| サービス名 | OpenAI Codex CLI |
| 役割 | 碧衣が生成した画像生成プロンプト・SNS投稿本文を、実行前に一往復だけレビューする外部レビュアー。小夜・帰灯・響では、生成した画像の評価も担う |
| サービスURL | https://github.com/openai/codex |
| スキル | `review_with_codex` → [SKILL.md](.claude/skills/review_with_codex/SKILL.md) |

備考: 画像生成エンジンが OpenAI の GPT Image であるため、同じ提供元のモデルにプロンプトを読ませて指摘を受けます。碧衣の肖像（小夜・帰灯・響）と結星の投影画像のプロンプトは、空間の表現（奥行きの層・距離感・広がり）を重点に、位置関係や構成の矛盾も含めて見てもらいます。このレビューでレビュアーが読むのはプロンプトの文面だけです。小夜・帰灯・響で受けた指摘は `image_logs` の `codex_findings` に残し、`review_image_feedback`（柱C）が繰り返しを集約してガイドラインと依頼文の修正案にします。

小夜・帰灯・響では、LINE への送信と申し送りの記録を終えた後に、**生成した画像も1枚添付して評価**を受け取り、`image_logs` の `codex_image_review` などに残します。評価は記録だけに使い、画像の作り直しや再送はしません。画像の送信先は、画像を生成している OpenAI と同じ提供元です。この評価だけを止める場合は `.env` の `CODEX_IMAGE_REVIEW_ENABLED` を `false` にします。

SNS投稿本文のレビューでは、サードパーティの Skill **yomiyasu** の推敲手順を依頼文に添え、日本語の読みやすさも見てもらいます。LINE の本文は codex へ渡さず、碧衣自身が **natural-japanese** の手順で読み直します（[LINE の本文を送る前の確認](.claude/docs/message_proofreading.md)）。

レビュー観点と依頼文の組み立ては [codexレビュー](.claude/docs/codex_review.md) を正とします。**任意の工程**であり、codex が未導入・未認証・時間切れのいずれでもレビューがスキップされるだけで、碧衣の処理は止まりません。

なお `codex exec --sandbox read-only` は**全ディスクの読み取りを許し、読み取り範囲を絞る設定は存在しません**（v0.153.4 で実測）。そのため `src/codex/review.ts` は、codex をリポジトリ外の一時ディレクトリで起動し、渡す環境変数も許可リストで絞って（`.env` の認証情報を引き渡さないで）実行します。あわせて依頼文側でもファイルの読み取りを禁じています。

### Cloudinary

| 項目 | 内容 |
|------|------|
| サービス名 | Cloudinary |
| 役割 | LINE への画像・動画・音声メッセージ送信に際し、ファイルを公開URLとしてホスティングする。あわせて、ユーザーから LINE で受け取った画像を非公開で保存する |
| サービスURL | https://cloudinary.com/ |
| 利用スキル | `send_line_image` / `send_line_audio`（アップロード後、LINEへメディア+テキストを同梱送信）、`download_line_image`（受信時に保存した画像の取得）。結星の動画は `src/cloudinary/upload_video.ts` でアップロードし（音を外し、確認用の静止画を取り出す）、`send_line_video` で送る |

受け取った画像は、Webhook（`functions/src/receiveLineMessage/`・`functions/src/receiveCheckinMessage/`）が配信タイプ `authenticated` で保存し、原本も加工版も署名付き URL でしか取得できないようにします。碧衣が LINE へ送る画像・動画は、LINE のサーバーが公開 URL から取りに来るため、従来どおり公開（`upload`）のままです。詳細は [functions/README.md](functions/README.md) の「受け取った画像の保存（Cloudinary）」を参照してください。

`send_line_audio` と `src/cloudinary/upload_audio.ts` は将来の音声モードで再利用できるよう汎用の音声送信経路として保持します。現在のモードからは呼び出しません。`assets/archives/audio_samples/` も過去の生成サンプルの記録として保持します。

Firestore に保存済みの `song_logs` / `song_feedback` / `song_feedback_reviews` はこのリポジトリ変更では削除しませんが、現在のプロファイルや Skill から読み出す経路はありません。


### Fetch MCP Server

| 項目 | 内容 |
|------|------|
| サービス名 | Fetch MCP Server |
| 役割 | Web ページを取得する MCP ツール。Claude 標準の fetch よりも性能が高いため導入 |
| MCP サーバー | https://github.com/modelcontextprotocol/servers/tree/main/src/fetch |

## 8. 二重実行防止・タイムアウト・リトライについて

### 設計方針（同時実行・複数回実行）

本プロジェクトは個人利用のスケジュール起動が中心であり、同時実行や意図しない複数回実行は運用上ほぼ起きない前提で設計しています。そのため、原子的な実行予約・分散ロック・idempotency key・明示的な再実行フラグによるガードなど、システムとしての厳密な同時実行・重複実行防止機構は**導入予定がありません**。

レビューや一般的なベストプラクティスを理由に、そうした機構の追加を求めないでください。対策が必要な場合は運用（手動起動の抑制・スケジュールの見直し）で扱います。

#### 作業領域（tmp/）の直列化

響（`talk`）モードの追加により、呼びかけの都度の起動が定期モードや別の響と重なりうるようになりました。碧衣の各スキルは `tmp/line_message.txt` `tmp/firestore_doc.txt` などの**固定名の一時ファイル**を使い、`send_daily_line.sh` は各試行の冒頭で `refresh_tmp.sh` を呼んで `tmp/` を掃除するため、実行が並走すると互いのファイルを消去・上書きします。

- `send_daily_line.sh` は `tmp/.runner.lock` に対する `flock` を取り、`tmp/` を使う処理全体を**直列化**します。ロックを取れない実行は既定で最大3600秒待ち（`RUNNER_LOCK_WAIT_SEC` で変更可）、待ちきれない場合は作業領域の衝突を避けるため中断します。
- `flock` が使えない環境では警告を出して直列化なしで続行します（従来と同じ挙動）。
- これは**作業領域の直列化であって、二重実行の防止ではありません**。待っている実行は順番が来れば実行されます。上記の設計方針（厳密な重複実行防止機構は導入しない）は変わらず、二重送信の抑止は `run_logs` のベストエフォートに委ねます。
- `refresh_tmp.sh` はドット始まりのファイル（`.empty` / `.runner.lock`）を掃除の対象外とします。ロックファイルを消すと直列化が壊れるためです。
- 対話起動（`run_aoi_daily` / `run_aoi_scribe` / `run_aoi_weekly`）の開始前処理 `prepare_interactive_run.sh` も同じ `tmp/.runner.lock` を使い、待たずにロックを取れたときだけ、そのロックの内側で `refresh_tmp.sh` を走らせます。他の実行が使用中なら掃除せずに中断します。`flock` が使えない環境では、`send_daily_line.sh` と同じく警告を出して直列化なしで続行します。
- 対話起動のロックは開始前処理の終了とともに解放され、対話セッションの間は保持しません（シェルの呼び出しをまたいでロックを持ち越せないため）。対話中の本体はロックの外で動くため、同じチェックアウトで `send_daily_line.sh` が動くと使用中の `tmp/` が掃除されえます。対話起動は `send_daily_line.sh` が動かないチェックアウト（ローカルなど）で行うか、同じチェックアウトなら定期実行や響の呼びかけと重ならない時間帯に行ってください。

### 二重実行防止（run_logs チェック）

現状の対策は次のベストエフォートのみです。

- `send_daily_line.sh` は `morning` / `noon` / `night` / `weekly` の実行前に Firestore の `run_logs` コレクションを参照し、当日の同モードの実行ログが存在する場合は Claude の起動をスキップして終了します。これにより、定期実行の重複や再起動によるメッセージの二重送信を抑えます
- 同スクリプトは Claude が正常終了（exit 0）したあとに `src/firebase/put_log.ts` で当日分の実行ログを書き込みます。この書き込みが無いと上記の実行前チェックが機能しないため、両者は対で扱ってください（記録に失敗しても警告のみで処理は成功扱いとします）
- 綴葉（`scribe`）など手動起動モードと、呼びかけの都度実行される響（`talk`）は、この実行前チェックの対象外です。響は同じ日に何度でも実行されることが仕様であり、同一日付の再実行によるスキップはしません。綴葉の二重投稿・二重送信の回避は運用者の判断に委ねます
- `run_logs` への書き込みは処理完了後の記録であり、排他制御や原子的予約の代替ではありません

`run_aoi_daily` / `run_aoi_scribe` スキルを対話モードから実行した場合も、モード処理完了後に `run_logs` へログを書き込みます（ただし実行前チェックはスキップし、再実行するかは運用者が判断します）。`run_aoi_weekly` スキルは例外で、開始前処理（`prepare_interactive_run.sh weekly`）で同じ日付の `run_logs` を確認し、実行済みであれば中断します（確認に失敗した場合も中断します）。

### タイムアウト・リトライ

タイムアウトは3つの層に分かれています。内側の層ほど短く、外側の層は最後の砦として働きます。

#### 層1: シェル（`send_daily_line.sh`）

APIやMCPサーバーの無応答によるハングアップを防ぐため、Claude の起動を `timeout` で包んでいます。

| 項目 | 値 |
|---|---|
| タイムアウト（通常モード。響を含む） | 1800秒（30分） |
| 最大リトライ回数 | 2回（初回含む） |
| リトライ間隔 | 30秒 |
| 作業領域ロックの待ち時間 | 3600秒（`RUNNER_LOCK_WAIT_SEC` で変更可） |

各試行を打ち切る時刻は、環境変数 `AOI_RUN_DEADLINE_EPOCH_SEC` で Claude へ渡します。送信後に行う画像の評価（`review_with_codex` の `--image`）は、評価の打ち切り時間に記録用の120秒を足した時間が残っていなければ、評価を省いて `skipped` を返します。評価の待ち時間で制限時間を超え、送信済みのモードがやり直されるのを避けるためです。二重送信を防ぐ仕組みではありません。

effort レベルは、ファイル生成を伴うモード（小夜・帰灯・結星）と、依頼によって画像生成まで含みうる響で `xhigh`、それ以外は `medium` です。

#### 層2: Bash ツール（`.claude/settings.json`）

Claude 内部の各コマンド実行の上限です。既定の120秒では画像生成が収まらずバックグラウンドへ回されるため、`env` で引き上げています。

| 環境変数 | 値 | 意味 |
|---|---|---|
| `BASH_DEFAULT_TIMEOUT_MS` | 300000（5分） | 明示指定がない場合の上限 |
| `BASH_MAX_TIMEOUT_MS` | 600000（10分） | 明示指定できる上限 |

#### 層3: CLI 自身（Firestore のみ）

Firestore は他の連携先（Todoist / Calendar 等の REST）と異なり gRPC で接続するため、接続が詰まると google-gax が指数バックオフで再試行し続け、クライアント側に期限がありません。上位任せにすると「結果不明のまま宙ぶらりん」になるので、`src/firebase/client.ts` で明示的に打ち切ります。

| 項目 | 値 |
|---|---|
| タイムアウト | 30000ms（`FIRESTORE_TIMEOUT_MS` で上書き可） |
| 終了コード | `124`（`timeout(1)` の慣習に合わせる） |

打ち切りは「待つのをやめる」だけでサーバ側の処理をキャンセルしないため、書き込み系のタイムアウトは**失敗ではなく結果不明**として扱う必要があります。標準エラーにその旨を出力します。

#### プロンプト層のグレースフルデグレード

Claude プロンプト層でも degradation を定義しています（[aoi_constraints.md](.claude/rules/aoi_constraints.md) 参照）。
ツール呼び出しが失敗した場合は1回だけ再試行し、それでも失敗した場合はそのステップをスキップして処理を継続します。
ただし**タイムアウトは「失敗」ではなく「結果不明」**として別扱いとし、書き込み・送信系は確認なしに再実行しません。

補助工程である codex レビュー（`review_with_codex`）は、この一般則の**明示的な例外**です。codex が未導入・未認証・時間切れ・実行失敗のいずれの場合も、`src/codex/review.ts` は終了コード 0 と `status` を返して正常終了し、碧衣は**再試行せず**レビュー前の成果物のまま次の手順へ進みます。生成した画像の評価も同じ扱いで、行えなかった日は `skipped` として記録だけを残します。レビューは品質を底上げする任意の工程であり、その失敗で日次モードの実行時間を消費することの方が損失が大きいためです。

### 対応する障害パターン

| 障害パターン | 対策 |
|---|---|
| ツールが応答を返さず無限待ち（真のハング） | シェルレベルの `timeout` で強制終了 → リトライ |
| ツールがエラーを返す（APIエラー、認証失敗など） | Claudeルールに基づきスキップして続行 |
| 一時的な障害（API瞬断など） | シェルリトライ + Claudeルールによるスキップ |
| Firestore（gRPC）の接続が詰まる | CLI 自身が30秒で打ち切り、終了コード `124` で結果不明を明示 |
| コマンドがBashツールの時間切れでバックグラウンドへ回される | 完了を確認してからターンを終える。書き込み・送信は再実行しない（[aoi_constraints.md](.claude/rules/aoi_constraints.md) / [long_sleep_execution.md](.claude/docs/long_sleep_execution.md)） |
| codex レビューが失敗・時間切れになる | `review.ts` が自前タイムアウト（既定240秒）で打ち切り、`status` を返して正常終了。碧衣は再試行せずレビュー前の成果物で続行。生成した画像の評価は送信後に行うため、既定180秒と短く打ち切る |

## 9. ライセンスについて

本プロジェクトは MIT License のもとで公開されています。同梱しているサードパーティの Skill のライセンスは [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) を参照してください。

```
MIT License

Copyright (c) 2026 kaneko

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
