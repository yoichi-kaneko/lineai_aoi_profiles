import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { NOTE_TYPE, isNoteType, parseNoteType } from "../../src/firebase/noteTypes.js";

const __dirname = fileURLToPath(new URL(".", import.meta.url));

describe("firebase/noteTypes", () => {
  it("定義済み type をすべて受け付ける", () => {
    for (const value of Object.values(NOTE_TYPE)) {
      expect(isNoteType(value)).toBe(true);
      expect(parseNoteType(value)).toBe(value);
    }
  });

  it("未知の type は拒否する", () => {
    expect(isNoteType("image_feedback")).toBe(false);
    expect(() => parseNoteType("image_feedback")).toThrow(/許可される値/);
  });

  it.each(["LINE_TEXT", "LINE_IMAGE"] as const)(
    "Webhook（functions）が書き込む %s の値がルートと一致している",
    (key) => {
      // functions は別パッケージのため import せず、定義の文字列を突き合わせる
      const source = readFileSync(
        resolve(__dirname, "../../functions/src/firebase/noteTypes.ts"),
        "utf8",
      );
      const match = source.match(new RegExp(`\\b${key}:\\s*"([^"]+)"`));
      expect(match?.[1]).toBe(NOTE_TYPE[key]);
    },
  );
});
