# 動画生成ガイドライン：結星（天縫が星座を描き出す10秒）

> **このファイルの位置づけ**
> 結星（weekly）モードで生成した一枚をもとに、天縫が星座を描き出していく10秒の動画を作るためのガイドラインです。
> 元になる画像の作り方は [weekly_image_guideline.md](weekly_image_guideline.md) を正とします。本ファイルは、完成した画像を**変えずに**、そこへ至るまでの動きを付ける手順だけを定めます。
> 呼び元は [modes/weekly.md](../modes/weekly.md) のステップ4-2です。動画を得られなかったときの扱いも、そちらに従います。

## 1. 何を作るか

投影が始まる前の暗いドームから始まり、天縫が星座とホログラムを描き出して、完成した一枚にたどり着く動画です。

| 項目 | 内容 |
|---|---|
| 長さ | 10秒（7秒で描き終え、残り3秒は余韻） |
| 比率・解像度 | 16:9、1280×720 |
| 先頭のフレーム | 投影前の画像（完成した画像の天井を暗くしたもの） |
| 末尾のフレーム | 完成した画像（3:2 の画像を 16:9 に切り抜いたもの） |
| 音 | 生成時には付ける。LINE へ届ける分は、アップロードのときに外す |

先頭と末尾の2枚を渡すのは、最後の絵を完成した画像と揃えるためです。画像を1枚だけ渡すと、途中で星座が2つに増えるなど、完成した画像と違う絵になります。

## 2. 手順

> 単独で試すときは、`send_daily_line.sh`（定期実行や、LINE の呼びかけで起動する響）が動かない時間帯に行ってください。`tmp/` が途中で掃除され、フレームや生成した動画が消えることがあります。

1. **画像を見る**: 完成した画像を Read ツールで開き、次を読み取ります。プロンプトはすべて、ここで読み取ったものをもとに書きます。
   * 碧衣の姿勢と、画面の左右どちらにいるか
   * ルリの位置と様子
   * 天縫が画面の左右どちらにいるか
   * 主役の星座の姿
   * 思い出のホログラムの数・位置・映っている情景
   * 演出効果（流れ星・オーロラ・星雲・天の川）
2. **先頭と末尾のフレームを作る**: セクション3に従います。
3. **プロンプトを書く**: セクション4・5に従って英語で書き、`tmp/gemini_video_prompt.txt` に保存します。
4. **動画を生成する**: 次のコマンドで生成します。通常は1分ほどですが、長引くことがあるため、Bash ツールの `timeout` に `600000` を指定してください（480秒で打ち切ります）。結果は1行の JSON で返り、`savedPath` が保存先です。

   ```bash
   pnpm exec tsx src/gemini/generate_video.ts "tmp/gemini_video_prompt.txt" "tmp/video_frame_start.png" "tmp/video_frame_end.png"
   ```

   生成のたびに課金されるため、**失敗してもやり直しません**。モードの制限時間までの残りが少ないときは、このコマンドが生成を始めずにエラーで終わります。

5. **アップロードする**: 次のコマンドで、音を外した動画を LINE へ渡せる URL にします。10〜20秒ほどかかります。

   ```bash
   pnpm exec tsx src/cloudinary/upload_video.ts "{savedPath}"
   ```

   結果は1行の JSON で返ります。`videoUrl`（動画）と `previewUrl`（再生前に表示される静止画）が、LINE へ渡す URL です。実行するたびに新しい動画として登録されるため、成功したアップロードを再実行しないでください。

6. **確かめる**: `checkSheetPath` の画像（動画から取り出した6枚の静止画）を、セクション6に従って確かめます。

## 3. 先頭と末尾のフレーム

```bash
pnpm exec tsx src/image/build_video_frames.ts "{完成した画像のパス}" --crop-top {上端から削る高さ} --dark-until {天井を暗くする下端の y} --keep "{中心x},{中心y},{横の半径},{縦の半径}"
```

`tmp/video_frame_start.png`（先頭）と `tmp/video_frame_end.png`（末尾）ができます。**座標はすべて、完成した画像（1536×1024）のものを使います。**

| 指定 | 決め方 |
|---|---|
| `--crop-top` | 上端から削る高さ（0〜160）。16:9 にするため、上下から合わせて160px を削る。主役の星座とホログラムの**いちばん高い上端**から、15px ほど余白を引いた値にする（上端が y=60 なら 45 前後）。計算した値が 0 を下回るときは 0、160 を超えるときは 160 にする。天縫の脚や碧衣の足元、床の荷物は切れてよい |
| `--dark-until` | ここより上を、投影前の闇にする。主役の星座とホログラムの**いちばん低い下端**より少し下にする。ここから160px かけて、客席の明るさへ戻る。この帯に、縁のオーロラや小さな星が薄く残るのは構わない |
| `--keep` | 闇に沈めずに残す楕円。碧衣の頭・長い髪・手に持ったタブレットや伸ばした手・ルリのうち、`--dark-until` より上か、その下160px の帯にかかるものに付ける。必要な数だけ繰り返す。楕円の外側へ半径の4分の1ほどぼけるため、残したいものがちょうど収まる大きさでよい。大きくしすぎると、隣の星座やホログラムまで投影前から見えてしまう |

作った2枚は Read ツールで開き、次を確かめます。外れていれば、値を直して作り直します（この段階は課金されません）。

* 先頭: 天井に星座・ホログラムが残っていない。碧衣の頭・髪・手に持ったものと、ルリが闇に沈んでいない（楕円の周りが、うっすら青く見えるのは構わない）
* 末尾: 主役の星座・ホログラム・碧衣の頭が切れていない

## 4. プロンプトの構成

次の順に、英語で書きます。**［固定］はセクション5の文をそのまま使い、［画像に合わせる］は、手順1で読み取った内容から毎回書き起こします。**

| 順 | 部分 | 書き方 |
|---|---|---|
| ① | 2枚の画像の役割 | ［固定］ |
| ② | 画風 | ［固定］ |
| ③ | カメラ | ［固定］ |
| ④ | `[0-1s]` 天縫が目を覚ます | ［画像に合わせる］天縫の位置 |
| ⑤ | `[1-4s]` 星と線が描かれ、カメラが寄る | ［画像に合わせる］星座の姿、線の描かれ方、演出効果 |
| ⑥ | `[4-7s]` 幻影とホログラムが現れ、カメラが戻る | ［画像に合わせる］星座の姿、ホログラムの情景と現れる順 |
| ⑦ | `[7-10s]` 余韻 | ［固定］（ランタンの句は、見えるときだけ）＋画像にあるものの小さな動き |
| ⑧ | 登場人物のふるまい | ［画像に合わせる］碧衣の姿勢、ルリの位置 |
| ⑨ | 描き加えない | ［固定］ |
| ⑩ | 音 | ［固定］を基本に、情景に合わせて少し変えてよい |

### 4-1. 描かれる順序

* 天縫の光 → 星 → 星を結ぶ線 → 星座の幻影 → ホログラムの順に現れます。前の段階のものが、後の段階を先取りしないように書きます。
* **線の段階では幻影を出しません**。`[1-4s]` では星と線だけで輪郭を描き、幻影（光る体や面）は `[4-7s]` で初めて現れると明記します。
* **ホログラムは現れるまで見せません**。`[1-4s]` では、ホログラムの場所に星空だけがあると明記します。
* 線がどこから描き始まり、どう進むかを、星座の姿に合わせて一言で書きます（舟なら船底から帆へ、花なら茎から花びらへ、山なら頂から稜線を下って低い峰へ、など）。
* 演出効果（流れ星・オーロラ・星雲・天の川）は、`[1-4s]` の冒頭で、小さな星と一緒に現れます。
* ホログラムは1つずつ現れます。画像にあるものをすべて、位置と情景を添えて、現れる順に書きます。順番に迷ったら、左から右、上から下とします。
* 星座とホログラムに似たもの（どちらも山、など）が映っているときは、`the mountain range constellation` と `the sepia picture of a snow-capped mountain` のように、別のものだと分かる言葉で書き分けます。

### 4-2. 登場人物

* 碧衣は `the girl with long light-blue hair`、ルリは `the small blue bird`、天縫は `the planetarium projector` と書きます。名前では伝わりません。
* 碧衣は、画像の姿勢のまま動かしません。姿勢ごとの書き方の例です。

  | 画像の姿勢 | 書き方の例 |
  |---|---|
  | 座席に腰掛けている | `stays seated with her back to the camera, looking up. She does not turn around or stand up.` |
  | 立っている | `stays standing with her back to the camera, looking up. She does not turn around or walk.` |
  | タブレットを持っている | `stays standing with her back to the camera, holding the glowing tablet in the same hand. She does not turn around or walk.` |
  | 星座へ手を伸ばしている | `stays standing with her back to the camera, keeping one hand raised toward the constellation. She does not turn around or lower her arm.` |

* ルリも、画像の位置から動かしません。空中にいるルリは、カメラが寄ったときに画面に残っていて構いません。

  | 画像の位置 | 書き方の例 |
  |---|---|
  | 碧衣の肩 | `stays perched on her shoulder and only tilts its head slightly.` |
  | 天縫の上 | `stays perched on the projector and only tilts its head slightly.` |
  | 空中 | `keeps hovering in the same place with slow, gentle wing beats, and does not fly away.` |

* ホログラムに人物が映っているときも、`the girl` とは書かず、`a cheerful dinner` のように場面として書きます。ドームの中の碧衣と混同させないためです。

### 4-3. 書き方の注意

* 秒の区切りは `[0-1s]` の形で書きます。`<FIRST_FRAME>` のような山括弧のタグは使いません。
* 一週間の出来事・日付・地名・人の名前は書きません。画像に見えるものだけを書きます。
* 画像に無いものを足しません。

## 5. 固定する文

### ① 2枚の画像の役割

```
Animate the transition between the two provided images as one single continuous shot with no scene cuts. The first image is the opening frame: a small planetarium dome just before the projection begins, its ceiling completely dark. The second image is the ending frame: the finished projection. The video must arrive at exactly the composition, constellation and pictures of the second image.
```

### ② 画風

```
Style: high-quality 2D anime, clean thin line art, flat cel shading. Keep this drawing style in every frame. Do not turn it into 3D or live action.
```

### ③ カメラ

```
Camera: the camera movement must be clearly visible, like a cinematic crane shot. Between 1 and 4 seconds the camera moves strongly toward the ceiling until the constellation fills most of the frame and the girl and the projector leave the frame. Between 4 and 7 seconds the camera moves back out to the original wide composition.
```

`slowly` や `gently` を付けると、カメラがほとんど動かなくなります。

### ⑦ 余韻

```
[7-10s] The projection is complete and the camera is completely still. Nothing new appears. Only small lingering motions remain: her long hair sways visibly in a soft breeze, the stars and holograms shimmer softly, the lantern flames flicker.
```

末尾のフレームにランタンが見えないときは、`, the lantern flames flicker` を省きます。オーロラや流れ星など、画像にあるものの小さな動きを1つ足して構いません。

### ⑨ 描き加えない

```
Keep the designs of the girl, the bird and the projector unchanged. Do not add any people, objects or text.
```

### ⑩ 音

```
Audio: quiet ambient planetarium hum with soft, delicate chimes. No dialogue, no singing.
```

## 6. 品質の確認

アップロードのコマンドが作った `tmp/video_check.png` を Read ツールで開き、完成した画像と見比べて、次を確かめます。動画から取り出した6枚の静止画が、次の順に並んでいます。

| | 左 | 右 |
|---|---|---|
| 上段 | 0.5秒（投影の始まり） | 2.5秒（線が描かれ始める） |
| 中段 | 3.5秒（星座に寄っている） | 5秒（幻影とホログラムが現れる） |
| 下段 | 7秒（描き終わり） | 終わりの直前（余韻） |

1. **碧衣・ルリ・天縫**: 姿が崩れていない。数が増えたり、途中で入れ替わったりしていない
2. **主役の星座**: 1つだけ描かれ、7秒以降は完成した画像と同じ姿になっている
3. **ホログラム**: 7秒以降の数・位置・情景が、完成した画像と同じになっている
4. **つながり**: 場面が切り替わらず、ひと続きに見える
5. **余計なもの**: 完成した画像に無い人物・物・文字が現れていない

1〜5のどれかに外れた動画は届けません。作り直しもしません。次の乱れは軽微なものとして、そのまま届けて構いません。

* ホログラムが現れる前に、うっすらと影が見える
* 星座の線が描かれる途中で、幻影が早めに現れる
* 途中の星や光の散り方が、完成した画像と違う
* 余韻の髪の揺れが、ごく小さい

## 7. 記述例

**画像**: 碧衣は左下で座席に腰掛け、ルリは右下の天縫の上に止まっている。主役の星座は列車。ホログラムは、左にセピアの山里、右に3つのビールグラス。演出効果は流れ星。

```
Animate the transition between the two provided images as one single continuous shot with no scene cuts. The first image is the opening frame: a small planetarium dome just before the projection begins, its ceiling completely dark. The second image is the ending frame: the finished projection. The video must arrive at exactly the composition, constellation and pictures of the second image.

Style: high-quality 2D anime, clean thin line art, flat cel shading. Keep this drawing style in every frame. Do not turn it into 3D or live action.

Camera: the camera movement must be clearly visible, like a cinematic crane shot. Between 1 and 4 seconds the camera moves strongly toward the ceiling until the constellation fills most of the frame and the girl and the projector leave the frame. Between 4 and 7 seconds the camera moves back out to the original wide composition.

[0-1s] The planetarium projector on the right wakes up. Its lens brightens and a soft beam of blue light rises toward the dark ceiling.
[1-4s] Small stars appear across the dome, and a few thin shooting stars streak past. In the center of the ceiling, bright stars light up one after another, and thin glowing lines travel from star to star, starting at the nose of the train and running back along its cars, drawing only the outline of the train constellation. Its translucent body is not visible yet, and the areas to its left and right show nothing but stars. The camera glides upward and zooms in until the constellation fills the frame.
[4-7s] Now the translucent glowing body of the train fades in over the lines for the first time. Then the two memory holograms bloom one by one out of drifting particles of light: the sepia mountain village on the left, then the three glasses of beer on the right. Meanwhile the camera pulls far back to the original wide composition.
[7-10s] The projection is complete and the camera is completely still. Nothing new appears. Only small lingering motions remain: her long hair sways visibly in a soft breeze, the stars and holograms shimmer softly, the lantern flames flicker.

Throughout the video the girl with long light-blue hair stays seated with her back to the camera, looking up. She does not turn around or stand up. The small blue bird stays perched on the projector and only tilts its head slightly. Keep the designs of the girl, the bird and the projector unchanged. Do not add any people, objects or text.

Audio: quiet ambient planetarium hum with soft, delicate chimes. No dialogue, no singing.
```
