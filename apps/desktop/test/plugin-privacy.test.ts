// The plugin's responses the app doesn't use (friends, mail, purchase numbers)
// are written only when asked for. Read in the source: it compiles against the
// installed game, so it can't run here.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const src = readFileSync(new URL("../../../tools/capture-steam/src/Plugin.cs", import.meta.url), "utf-8");

it("unused responses are off by default, under a key old configs don't hold", () => {
  expect(src).toMatch(/Config\.Bind\("Capture", "KeepUnusedResponses", false,/);
  expect(src).not.toContain('Config.Bind("Capture", "KeepUnknown"');
  expect(src.match(/\bWriteUnknown\(p2/g)).toHaveLength(1);
  expect(src).toContain("if (_keepUnknown) WriteUnknown(p2, json);");
});

it("the rewards they carry are journaled whatever the setting", () => {
  expect(src).toContain("if (HasReward(json)) AppendJournal(p2, JournalFields.Keep(json));");
  expect(src).not.toMatch(/if \(!_keepUnknown\) return/);
});
