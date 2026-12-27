using System;
using System.Collections.Generic;
using System.Linq;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace GearSolverCapture
{
    /// <summary>What the journal keeps of a response journaled only because it
    /// gives something (0.10.4): the fields the app folds, nothing else. The
    /// others can be about other players: the end of an arena fight lists the
    /// next opponents, with their names and ids. Nothing from the game here, so
    /// tools/capture-steam-test runs it for real.</summary>
    internal static class JournalFields
    {
        /// <summary>Read by apps/desktop/src/equip-events.ts (<c>ANY_REWARD</c>,
        /// <c>rewardsOf</c>) and account-events.ts, which also reads
        /// <c>Asset_&lt;n&gt;</c>. A field the app starts to read there is added here
        /// (apps/desktop/test/journal-fields.test.ts).</summary>
        internal static readonly HashSet<string> Kept = new HashSet<string>(StringComparer.Ordinal)
        {
            "RewardList", "GradeRewardList", "ClearRewardList",
            "MaterialItemList", "UseItemList", "UpdateItemList", "Item",
            "AssetList", "AssetData", "UpdateAssetList",
            "Character", "CharData", "CharacterPiece", "CharBreakPieceInfo",
        };

        /// <summary><paramref name="json"/> (an object) on one line, with these
        /// fields only, their values as received.</summary>
        internal static string Keep(string json)
        {
            // Dates and decimals stay as the game wrote them.
            var settings = new JsonSerializerSettings { DateParseHandling = DateParseHandling.None, FloatParseHandling = FloatParseHandling.Decimal };
            var all = JsonConvert.DeserializeObject<JObject>(json, settings);
            var kept = new JObject(all.Properties().Where(p => Kept.Contains(p.Name) || p.Name.StartsWith("Asset_", StringComparison.Ordinal)));
            return kept.ToString(Formatting.None);
        }
    }
}
