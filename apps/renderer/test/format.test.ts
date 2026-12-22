import { describe, expect, it } from "vitest";
import { counted, num } from "../src/lib/format.js";

describe("numbers on screen", () => {
  it("are grouped the English way on any PC", () => {
    expect(num(4230188)).toBe("4,230,188");
    expect(num(999)).toBe("999");
  });
  it("agree with their noun", () => {
    expect(counted(1, "hero", "heroes")).toBe("1 hero");
    expect(counted(1598, "piece")).toBe("1,598 pieces");
  });
});
