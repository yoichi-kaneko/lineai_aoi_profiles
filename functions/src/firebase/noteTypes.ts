/**
 * Webhook（受信側）で扱う、Firestore の `notes` コレクションの `type` の値。
 * 値と説明の正本はルートの `src/firebase/noteTypes.ts` で、各値の意味はそちらの JSDoc を参照する。
 * ここには受信側で許可する範囲だけを置き、ルートだけにある値（`scribe_handover` など）は持たない。
 * Webhook が書き込む `LINE_TEXT` / `LINE_IMAGE` は、ルートの `test/firebase/noteTypes.test.ts` で値の一致を確かめる。
 */
export const NOTE_TYPE = {
  FROM_AOI: "from_aoi",
  OFF_MOUNTAIN: "off_mountain",
  UP_MOUNTAIN: "up_mountain",
  STAY_MOUNTAIN: "stay_mountain",
  /** `receiveLineMessage` がユーザーのテキストメッセージを記録するときに書き込む。 */
  LINE_TEXT: "line_text",
  /** `receiveLineMessage` がユーザーの画像メッセージを記録するときに書き込む。 */
  LINE_IMAGE: "line_image",
  LOCATION_URL: "location_url",
  LINE_UNDELIVERED: "line_undelivered",
  NIGHT_HANDOVER: "night_handover",
} as const;

/** {@link NOTE_TYPE} の値の union。 */
export type NoteType = (typeof NOTE_TYPE)[keyof typeof NOTE_TYPE];

const NOTE_TYPE_SET = new Set<string>(Object.values(NOTE_TYPE));

export function isNoteType(value: string): value is NoteType {
  return NOTE_TYPE_SET.has(value);
}

/** CLI や検証用。許可されない値のときは例外を投げる。 */
export function parseNoteType(value: string): NoteType {
  if (!isNoteType(value)) {
    throw new Error(
      `不正な type: "${value}"。許可される値: ${Array.from(NOTE_TYPE_SET).sort().join(", ")}`,
    );
  }
  return value;
}
