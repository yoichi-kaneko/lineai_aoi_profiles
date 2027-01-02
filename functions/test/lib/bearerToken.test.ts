import { describe, expect, it } from "vitest";
import { verifyBearerToken } from "../../src/lib/bearerToken";

describe("lib/bearerToken", () => {
  it("一致するトークンを受け付ける", () => {
    expect(verifyBearerToken("Bearer secret-token", "secret-token")).toBe("ok");
    expect(verifyBearerToken("bearer  secret-token ", "secret-token")).toBe("ok");
    expect(verifyBearerToken(["Bearer secret-token"], "secret-token")).toBe("ok");
  });

  it.each([undefined, "", "Bearer", "Bearer ", "secret-token", "Basic secret-token", "Bearer a b"])(
    "ヘッダーが無い・Bearer の形でないものは missing とする: %s",
    (header) => {
      expect(verifyBearerToken(header, "secret-token")).toBe("missing");
    },
  );

  it.each(["Bearer other", "Bearer secret-token2", "Bearer SECRET-TOKEN", "Bearer ****"])(
    "値が違うものは mismatch とする: %s",
    (header) => {
      expect(verifyBearerToken(header, "secret-token")).toBe("mismatch");
    },
  );

  it("期待するトークンが空なら、何が来ても受け付けない", () => {
    expect(verifyBearerToken("Bearer x", "")).not.toBe("ok");
  });
});
