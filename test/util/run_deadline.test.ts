import { describe, expect, it } from "vitest";
import { hasTimeLeft } from "../../src/util/run_deadline";

describe("hasTimeLeft", () => {
  const nowMs = 1_800_000_000_000;
  const deadlineIn = (sec: number) => ({
    AOI_RUN_DEADLINE_EPOCH_SEC: String(nowMs / 1000 + sec),
  });

  it("必要な時間がちょうど残っていれば true、足りなければ false", () => {
    expect(hasTimeLeft(deadlineIn(60), 60_000, nowMs)).toBe(true);
    expect(hasTimeLeft(deadlineIn(59), 60_000, nowMs)).toBe(false);
    expect(hasTimeLeft(deadlineIn(-1), 0, nowMs)).toBe(false);
  });

  it.each([undefined, "", "abc", "0", "-1", "1.5"])(
    "打ち切り時刻が無い・読めないときは、残っているとする: %s",
    (value) => {
      expect(hasTimeLeft({ AOI_RUN_DEADLINE_EPOCH_SEC: value }, 60_000, nowMs)).toBe(true);
    },
  );
});
