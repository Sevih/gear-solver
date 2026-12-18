// The marks under a hero in Progress (board B, sevih 18/12): one per place, in
// a fixed order, the state of the axis (or of both EE) in it.
import { describe, expect, it } from "vitest";
import { axisMarks, type HeroCost, type PaidLine } from "../src/lib/heroes/heroCosts.js";
import type { AxisId, HeroProgressRow, ProgressAxis } from "../src/lib/heroes/heroProgress.js";

const axis = (id: AxisId, done: number, excluded = false): ProgressAxis =>
  ({ id, label: id, now: "0", goal: "1", levels: [0], done, ...(excluded ? { excluded: true as const } : {}) });
const row = (axes: ProgressAxis[]) =>
  ({ axes, left: axes.filter((a) => a.done < 1 && !a.excluded) }) as unknown as HeroProgressRow;
const line = (need: number, short: number | null): PaidLine => ({ kind: "gold", need, short });
const marks = (r: HeroProgressRow, axes: HeroCost["axes"]) =>
  axisMarks(r, { axes, status: "short" }).map((m) => `${m.slot} ${m.state}`);

describe("axisMarks", () => {
  it("one mark per place, in the fixed order, whatever the axes' order", () => {
    const r = row([axis("transcend", 1), axis("ee", 1), axis("affinity", 1), axis("fusion", 1), axis("level", 1)]);
    expect(marks(r, {})).toEqual(["level max", "skills max", "affinity max", "ee max", "transcend max"]);
  });

  it("enough, almost (every line ≥ 80 %), short, not known", () => {
    const r = row([axis("level", 0.5), axis("skills", 0.5), axis("affinity", 0.5), axis("ee", 0.5), axis("transcend", 0.5)]);
    expect(marks(r, {
      level: [line(100, 0)],
      skills: [line(100, 20), line(10, 2)],
      affinity: [line(100, 21)],
      ee: [line(100, null)],
    })).toEqual(["level pay", "skills near", "affinity short", "ee unknown", "transcend unknown"]);
  });

  it("an axis left out shows struck, and both EE share one place: the further from done shows", () => {
    const r = row([axis("level", 0.5, true), axis("ee", 1), axis("eeFusion", 0.5)]);
    expect(marks(r, { eeFusion: [line(10, 1)] })).toEqual(["level excluded", "ee near"]);
    const out = row([axis("ee", 0.5, true), axis("eeFusion", 0.5, true)]);
    expect(marks(out, {})).toEqual(["ee excluded"]);
    const one = row([axis("ee", 0.5, true), axis("eeFusion", 0.5)]);
    expect(marks(one, { eeFusion: [line(10, 0)] })).toEqual(["ee pay"]);
  });

  it("at a target set below the maximum: « target », not « max »; the label says so", () => {
    const atTarget: ProgressAxis = { ...axis("level", 1), now: "100", goal: "100", max: "120" };
    const r = row([atTarget, axis("skills", 1)]);
    const m = axisMarks(r, { axes: {}, status: "short" });
    expect(m.map((x) => `${x.slot} ${x.state}`)).toEqual(["level target", "skills max"]);
  });
});
