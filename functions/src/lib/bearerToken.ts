import { createHash, timingSafeEqual } from "node:crypto";

export type BearerTokenResult = "ok" | "missing" | "mismatch";

function sha256(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

/**
 * `Authorization: Bearer <トークン>` を、期待するトークンと照合する。
 *
 * 比較にかかる時間からトークンを推測されないよう、長さをそろえるためにハッシュ化してから
 * `timingSafeEqual` で比べる。ヘッダーが無いか Bearer の形式でない（`missing`）のか、値が違う
 * （`mismatch`）のかは、呼び出し側がログで見分けられるように分けて返す（応答では区別しない）。
 */
export function verifyBearerToken(
  authorization: string | string[] | undefined,
  expectedToken: string,
): BearerTokenResult {
  const header = Array.isArray(authorization) ? authorization[0] : authorization;
  const token = /^Bearer +(\S+) *$/i.exec(header ?? "")?.[1];
  if (!token || expectedToken === "") {
    return "missing";
  }
  return timingSafeEqual(sha256(token), sha256(expectedToken)) ? "ok" : "mismatch";
}
