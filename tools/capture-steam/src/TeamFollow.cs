using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using Newtonsoft.Json.Linq;

namespace GearSolverCapture
{
    /// <summary>The preparation screen's teams, read in the client (0.10.5).
    /// The game only sends <c>/user/deckUpdate</c> for what differs from a copy
    /// taken when the screen opens. Opening a hero's page from it and coming
    /// back takes the copy again, the change already in it: the game plays with
    /// the new team and never sends it. Same after loading a Singularity lineup.
    ///
    /// So the client's own teams are read every second, and a change that holds
    /// for <see cref="HoldSeconds"/> is journaled as the game's request would be.
    /// Read only, no request. Nothing from the game here (reflection by name), so
    /// tools/capture-steam-test runs it for real. Main thread only.</summary>
    internal static class TeamFollow
    {
        private const int Size = 4;
        private const double EverySeconds = 1;
        /// <summary>A team being made changes hero by hero.</summary>
        internal const double HoldSeconds = 3;
        private const BindingFlags Any = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance;

        private sealed class Waiting { public string[] Members; public DateTime Since; }

        /// <summary>Team number → its heroes as the app knows them; null until
        /// the account's teams are loaded.</summary>
        private static Dictionary<int, string[]> _known;
        private static readonly Dictionary<int, Waiting> Changed = new Dictionary<int, Waiting>();
        private static DateTime _next;

        /// <summary>The names <see cref="Read"/> can't do without that the client no
        /// longer has, from the type of <c>CPlayer.Deck</c>; empty when all are there (R-532).</summary>
        internal static List<string> Missing(Type decks)
        {
            var list = TypeOf(decks, "CharacterDeckList");
            var deck = list != null && list.IsGenericType && typeof(IList).IsAssignableFrom(list) ? list.GetGenericArguments()[0] : null;
            if (deck == null) return new List<string> { decks.Name + ".CharacterDeckList" };
            var missing = new List<string>();
            var members = TypeOf(deck, "MemberList");
            if (members == null || !typeof(IList).IsAssignableFrom(members)) missing.Add(deck.Name + ".MemberList");
            // Without it a friend's hero would pass for the player's.
            if (TypeOf(deck, "SupporterCharUID") == null) missing.Add(deck.Name + ".SupporterCharUID");
            return missing;
        }

        private static Type TypeOf(Type t, string name) => t.GetProperty(name, Any)?.PropertyType ?? t.GetField(name, Any)?.FieldType;

        /// <summary>A read failed: nothing more until the next login's teams.</summary>
        internal static void Stop()
        {
            _known = null;
            Changed.Clear();
        }

        /// <summary>The client just took the account's teams, those of
        /// <c>user_character.json</c>. <paramref name="decks"/> is <c>CPlayer.Deck</c>.</summary>
        internal static void Loaded(object decks)
        {
            Changed.Clear();
            _next = DateTime.MinValue;
            var teams = Read(decks);
            _known = teams?.ToDictionary(t => t.Num, t => t.Members);
        }

        /// <summary>The game sent these teams itself: already journaled.</summary>
        internal static void Sent(JArray teams)
        {
            if (_known == null) return;
            foreach (var t in teams.OfType<JObject>())
                if (t["CharList"] is JArray heroes && t["Num"] != null)
                    _known[(int)t["Num"]] = Enumerable.Range(0, Size).Select(i => i < heroes.Count ? Uid((string)heroes[i]) : "0").ToArray();
        }

        /// <summary>Every frame. The teams that changed without a request, as
        /// <c>/user/deckUpdate</c> has them, once; else null.</summary>
        internal static JObject Take(Func<object> decks, DateTime now)
        {
            if (_known == null || now < _next) return null;
            _next = now.AddSeconds(EverySeconds);
            var teams = Read(decks());
            // Logged out: the next login loads them again.
            if (teams == null) { Stop(); return null; }
            var list = new JArray();
            foreach (var t in teams)
            {
                if (!Differs(t)) { Changed.Remove(t.Num); continue; }
                if (!Changed.TryGetValue(t.Num, out var w) || !w.Members.SequenceEqual(t.Members))
                {
                    Changed[t.Num] = new Waiting { Members = t.Members, Since = now };
                    continue;
                }
                if ((now - w.Since).TotalSeconds < HoldSeconds) continue;
                Changed.Remove(t.Num);
                _known[t.Num] = t.Members;
                // No DeckName: the app keeps the one it has.
                var team = new JObject { ["Num"] = t.Num, ["CharList"] = new JArray(t.Members) };
                var power = Power(t);
                if (power != null) team["BattlePower"] = power.Value;
                list.Add(team);
            }
            return list.Count == 0 ? null : new JObject { ["DeckList"] = list };
        }

        private sealed class Team
        {
            public int Num;
            /// <summary>"0": an empty position, or a friend's hero, as the game sends it.</summary>
            public string[] Members;
            /// <summary>The position of a friend's hero, -1 for none.</summary>
            public int Lent = -1;
            public string LentUid;
            public object Deck;
        }

        /// <summary>A friend's hero alone isn't a change (the game's own rule).</summary>
        private static bool Differs(Team t)
        {
            _known.TryGetValue(t.Num, out var known);
            for (var i = 0; i < Size; i++) if (i != t.Lent && t.Members[i] != (known == null ? "0" : known[i])) return true;
            return false;
        }

        /// <summary>null when there is no team; throws when they can't be read.</summary>
        private static List<Team> Read(object decks)
        {
            if (decks == null) return null;
            var list = Value(decks, "CharacterDeckList") as IList;
            if (list == null) throw new MissingMemberException(decks.GetType().Name, "CharacterDeckList");
            if (list.Count == 0) return null;
            var teams = new List<Team>();
            for (var num = 0; num < list.Count; num++)
            {
                if (list[num] == null) continue;
                var members = Value(list[num], "MemberList") as IList;
                if (members == null) throw new MissingMemberException(list[num].GetType().Name, "MemberList");
                if (members.Count != Size) continue;
                var lent = Uid(Value(list[num], "SupporterCharUID")?.ToString());
                var t = new Team { Num = num, Deck = list[num], LentUid = lent, Members = new string[Size] };
                for (var i = 0; i < Size; i++)
                {
                    t.Members[i] = Uid(members[i]?.ToString());
                    if (lent != "0" && t.Members[i] == lent) { t.Lent = i; t.Members[i] = "0"; }
                }
                teams.Add(t);
            }
            return teams;
        }

        /// <summary>The CP of the player's heroes added up, as the game does (<c>GetAvgLevelAndBattlePower</c>).</summary>
        private static int? Power(Team t)
        {
            var heroes = Value(t.Deck, "UseCharacterDataList") as IEnumerable;
            if (heroes == null) return null;
            var sum = 0;
            foreach (var h in heroes)
            {
                if (h == null || (t.Lent >= 0 && Value(h, "UID")?.ToString() == t.LentUid)) continue;
                var power = Value(h, "BattlePower");
                if (power == null) return null;
                sum += Convert.ToInt32(power);
            }
            return sum;
        }

        private static string Uid(string uid) => string.IsNullOrEmpty(uid) ? "0" : uid;

        private static object Value(object of, string name)
        {
            if (of == null) return null;
            var property = of.GetType().GetProperty(name, Any);
            return property != null ? property.GetValue(of, null) : of.GetType().GetField(name, Any)?.GetValue(of);
        }
    }
}
