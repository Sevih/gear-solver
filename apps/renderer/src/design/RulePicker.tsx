/**
 * The small « Pick » selector of a rule (`lib/solver/pickRule.ts`): how a
 * build is picked among a solve's results when nobody picks it — a Teams
 * member (« Build team ») or a preset (« Re-optimize presets »). The first
 * option is the hero's class default, « ‹rule› (class) »; choosing it clears
 * the stored rule.
 */
import { isPickRule, pickRuleLabel, PICK_RULES, type PickRule } from "../lib/solver/pickRule.js";

export function RulePicker({ rule, fallback, onChange, label, title, caption = "Pick" }: {
  rule: PickRule | null;
  /** The class default, shown first. */
  fallback: PickRule;
  onChange: (rule: PickRule | null) => void;
  /** The select's accessible name. */
  label: string;
  title: string;
  /** The word before the list. */
  caption?: string;
}) {
  return (
    <label
      className="inline-flex h-8 items-center gap-1.5 rounded-md border border-white/8 bg-black/25 px-2 text-[12.5px] text-zinc-300"
      title={title}
    >
      <span className="whitespace-nowrap">{caption}</span>
      <select
        value={rule ?? ""}
        onChange={(e) => onChange(isPickRule(e.target.value) ? e.target.value : null)}
        aria-label={label}
        className="bg-transparent text-[12.5px] text-white focus:outline-none"
      >
        <option value="">{`${pickRuleLabel(fallback)} (class)`}</option>
        {PICK_RULES.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
      </select>
    </label>
  );
}
