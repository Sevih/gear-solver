using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace GearSolverCapture
{
    /// <summary>The World Boss ranking as the app keeps it (0.10.0): what is
    /// written, from the answers and the files already there. Nothing from the
    /// game here, so tools/capture-steam-test runs it for real.
    /// No player is named: their name is dropped and their id becomes a code
    /// (<see cref="PlayerCode"/>) that only this install can compute.</summary>
    internal static class RankedFiles
    {
        /// <summary>A season lasts a week: older teams go.</summary>
        internal const int KeepDays = 14;
        internal const int KeepDecks = 40;

        /// <summary>The same player gives the same code from one season to the
        /// next, on this install only (<paramref name="key"/> is random).</summary>
        internal static string PlayerCode(string key, string serverGroup, string userUid)
        {
            using (var h = new HMACSHA256(Encoding.UTF8.GetBytes(key)))
                return string.Concat(h.ComputeHash(Encoding.UTF8.GetBytes(serverGroup + ":" + userUid)).Take(8).Select(b => b.ToString("x2")));
        }

        /// <summary>The rankings file with one league's lists replaced.</summary>
        internal static string Ranking(string current, string response, string league, string key, DateTime now)
        {
            var file = Read(current);
            var res = Read(response);
            if (!(file["Leagues"] is JObject leagues)) file["Leagues"] = leagues = new JObject();
            leagues[league] = new JObject
            {
                ["At"] = now.ToString("o"),
                ["RankingList"] = Rows(res["RankingList"], key),
                ["GlobalRankingList"] = Rows(res["GlobalRankingList"], key),
            };
            return file.ToString(Formatting.None);
        }

        /// <summary>The teams file with this one first, in place of the same
        /// player's former one; null when the answer has no team.</summary>
        internal static string Decks(string current, string response, string league, string player, DateTime now)
        {
            if (!(Read(response)["RankingUserDeckData"] is JObject deck)) return null;
            var decks = new JArray { new JObject { ["At"] = now.ToString("o"), ["League"] = league, ["Player"] = player, ["RankingUserDeckData"] = deck } };
            if (Read(current)["Decks"] is JArray former)
                foreach (var d in former.OfType<JObject>())
                {
                    DateTime at;
                    if (decks.Count >= KeepDecks) break;
                    if ((string)d["Player"] == player && (string)d["League"] == league) continue;
                    if (!DateTime.TryParse((string)d["At"], null, System.Globalization.DateTimeStyles.RoundtripKind, out at) || (now - at).TotalDays > KeepDays) continue;
                    decks.Add(d);
                }
            return new JObject { ["Decks"] = decks }.ToString(Formatting.None);
        }

        private static JArray Rows(JToken list, string key)
        {
            var rows = new JArray();
            foreach (var r in (list as JArray ?? new JArray()).OfType<JObject>())
                rows.Add(new JObject
                {
                    ["Player"] = PlayerCode(key, (string)r["ServerGroupUID"], (string)r["UserUID"]),
                    ["Ranking"] = r["Ranking"],
                    ["TotalDamage"] = r["TotalDamage"],
                    ["FavoriteCharID"] = r["FavoriteCharID"],
                });
            return rows;
        }

        /// <summary>An unreadable or missing text reads as an empty object.
        /// Dates stay text, or they would be rewritten in another form.</summary>
        private static JObject Read(string json)
        {
            if (string.IsNullOrEmpty(json)) return new JObject();
            try
            {
                using (var r = new JsonTextReader(new StringReader(json)) { DateParseHandling = DateParseHandling.None })
                    return JObject.Load(r);
            }
            catch (JsonException) { return new JObject(); }
        }
    }
}
