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
            Renumber(deck);
            var decks = new JArray { new JObject { ["At"] = now.ToString("o"), ["League"] = league, ["Player"] = player, ["RankingUserDeckData"] = deck } };
            if (Read(current)["Decks"] is JArray former)
                foreach (var d in former.OfType<JObject>())
                {
                    DateTime at;
                    if (decks.Count >= KeepDecks) break;
                    if ((string)d["Player"] == player && (string)d["League"] == league) continue;
                    if (!DateTime.TryParse((string)d["At"], null, System.Globalization.DateTimeStyles.RoundtripKind, out at) || (now - at).TotalDays > KeepDays) continue;
                    if (d["RankingUserDeckData"] is JObject old) Renumber(old);
                    decks.Add(d);
                }
            return new JObject { ["Decks"] = decks }.ToString(Formatting.None);
        }

        /// <summary>The game's own numbers for this player's heroes and pieces
        /// become 1, 2, 3…, the same one everywhere in the team; the server group
        /// and the moment each hero was obtained go (to the millisecond, it is
        /// as good as a number): two shared files can't be matched by them. 0 (nobody
        /// wears it) stays 0. Doing it twice changes nothing.</summary>
        private static void Renumber(JObject deck)
        {
            var seen = new Dictionary<string, int>(StringComparer.Ordinal);
            foreach (var p in deck.Descendants().OfType<JProperty>().ToList())
            {
                if (p.Name == "ServerGroupUID" || p.Name == "CreateTime") { p.Remove(); continue; }
                if ((p.Name != "CharUID" && p.Name != "ItemUID") || !(p.Value is JValue v)) continue;
                var id = Convert.ToString(v.Value, System.Globalization.CultureInfo.InvariantCulture);
                if (string.IsNullOrEmpty(id) || id == "0") continue;
                var key = p.Name + id;
                int n;
                if (!seen.TryGetValue(key, out n)) seen[key] = n = seen.Count + 1;
                p.Value = n.ToString(System.Globalization.CultureInfo.InvariantCulture);
            }
        }

        /// <summary>The answers seen and not yet applied, one per path. The
        /// answer comes first, then the request that says whose it is: with two
        /// answers waiting, nothing tells which is whose, so neither is given
        /// and the player is opened again. An answer without a team or a
        /// ranking (an error) never waits.</summary>
        internal sealed class Answers
        {
            private readonly Dictionary<string, string> _held = new Dictionary<string, string>(StringComparer.Ordinal);
            private readonly HashSet<string> _doubt = new HashSet<string>(StringComparer.Ordinal);

            internal void Seen(string path, string response)
            {
                var res = Read(response);
                if (!(res["RankingUserDeckData"] is JObject || res["RankingList"] is JArray || res["GlobalRankingList"] is JArray)) return;
                string held;
                if (_held.TryGetValue(path, out held) && held != response) _doubt.Add(path);
                _held[path] = response;
            }

            internal string Take(string path)
            {
                string held;
                if (!_held.TryGetValue(path, out held)) return null;
                _held.Remove(path);
                return _doubt.Remove(path) ? null : held;
            }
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
