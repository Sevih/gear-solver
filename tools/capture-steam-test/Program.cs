using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;

namespace GearSolverCapture
{
    /// <summary>One file held open by "another program" (FileShare.None), as an
    /// antivirus or a sync tool does. Exit code 1 if a case fails.</summary>
    internal static class Program
    {
        // The client's classes, by the names TeamFollow reads.
        private sealed class Decks { public List<Deck> CharacterDeckList { get; set; } }
        private sealed class RenamedDecks { public List<Hero> CharacterDeckList { get; set; } }
        private sealed class Hero { public long UID; public int BattlePower { get; set; } }
        private sealed class Deck
        {
            public Deck(params long[] heroes)
            {
                MemberList = heroes.ToList();
                UseCharacterDataList = heroes.Select(h => h == 0 ? null : new Hero { UID = h, BattlePower = (int)h }).ToList();
            }
            public List<long> MemberList { get; }
            public List<Hero> UseCharacterDataList { get; }
            public long SupporterCharUID { get; set; }
        }

        private static int _failed;

        private static void Case(string name, Action<string> run)
        {
            var dir = Directory.CreateTempSubdirectory("gs-capture-").FullName;
            try { run(dir); Console.WriteLine($"ok    {name}"); }
            catch (Exception e) { _failed++; Console.WriteLine($"FAIL  {name}: {e.Message}"); }
            finally { Directory.Delete(dir, true); }
        }

        private static void Equal(string expected, string actual)
        {
            if (expected != actual) throw new Exception($"expected \"{expected}\", got \"{actual}\"");
        }

        /// <summary>Hold <paramref name="file"/> for <paramref name="ms"/>.</summary>
        private static Task Hold(string file, int ms)
        {
            var held = new FileStream(file, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None);
            return Task.Run(() => { Thread.Sleep(ms); held.Dispose(); });
        }

        private static int Main()
        {
            Case("the ranking: no name, no id, one list per league, the same code everywhere", dir =>
            {
                var now = new DateTime(2026, 12, 23, 12, 0, 0, DateTimeKind.Utc);
                var res = "{\"RankingList\":[],\"GlobalRankingList\":[{\"UserUID\":\"555001\",\"ServerGroupUID\":5,\"HeroName\":\"Someone\",\"FavoriteCharID\":7,\"Ranking\":1,\"TotalDamage\":90}]}";
                var a = RankedFiles.Ranking(null, res, "9", "k", now);
                var b = RankedFiles.Ranking(a, res, "8", "k", now);
                var code = RankedFiles.PlayerCode("k", "5", "555001");
                Equal("16", code.Length.ToString());
                Equal("False", (code == RankedFiles.PlayerCode("other", "5", "555001")).ToString());
                Equal("{\"Leagues\":{\"9\":{\"At\":\"2026-12-23T12:00:00.0000000Z\",\"RankingList\":[],\"GlobalRankingList\":[{\"Player\":\"" + code + "\",\"Ranking\":1,\"TotalDamage\":90,\"FavoriteCharID\":7}]}}}", a);
                Equal("True True False False", $"{b.Contains("\"9\"")} {b.Contains("\"8\"")} {b.Contains("Someone")} {b.Contains("555001")}");
            });

            Case("the teams opened: newest first, one per player and league, the old ones gone", dir =>
            {
                var now = new DateTime(2026, 12, 23, 12, 0, 0, DateTimeKind.Utc);
                Func<string, string> of = d => "{\"RankingUserDeckData\":{\"Damage\":" + d + ",\"SomeTime\":\"2026-01-02T03:04:05\"}}";
                var f = RankedFiles.Decks(null, of("1"), "9", "a", now.AddDays(-20));
                f = RankedFiles.Decks(f, of("2"), "9", "b", now.AddDays(-2));
                f = RankedFiles.Decks(f, of("3"), "9", "c", now.AddDays(-1));
                f = RankedFiles.Decks(f, of("4"), "9", "b", now);
                Func<string, string> shown = x => string.Join(",", System.Text.RegularExpressions.Regex.Matches(x, "\"Damage\":(\\d+)").Select(m => m.Groups[1].Value));
                Equal("4,3", shown(f));
                Equal("True", f.Contains("2026-01-02T03:04:05\"").ToString());
                Equal("5,4,3", shown(RankedFiles.Decks(f, of("5"), "8", "b", now)));
                Equal("", RankedFiles.Decks(f, "{\"RankingUserDeckData\":null}", "9", "d", now) ?? "");
                Equal("6", shown(RankedFiles.Decks("{half", of("6"), "9", "d", now)));
                for (var i = 0; i < 60; i++) f = RankedFiles.Decks(f, of("7"), "9", "p" + i, now);
                Equal("40", shown(f).Split(',').Length.ToString());
            });

            Case("an opened team keeps no number of the game nor the time a hero was obtained: heroes and pieces renumbered, still linked", dir =>
            {
                var now = new DateTime(2026, 12, 23, 12, 0, 0, DateTimeKind.Utc);
                var deck = "{\"RankingUserDeckData\":{\"CharAndItemList\":[{\"CharData\":{\"CharUID\":\"9000001\",\"CharID\":7,\"CreateTime\":\"2026-01-02T03:04:05.678Z\"},\"ItemList\":[{\"ItemUID\":\"9000001\",\"CharUID\":\"9000001\"},{\"ItemUID\":\"8000002\",\"CharUID\":\"0\"}]}],\"ServerGroupUID\":5}}";
                var f = RankedFiles.Decks(null, deck, "9", "a", now);
                var want = "{\"CharAndItemList\":[{\"CharData\":{\"CharUID\":\"1\",\"CharID\":7},\"ItemList\":[{\"ItemUID\":\"2\",\"CharUID\":\"1\"},{\"ItemUID\":\"3\",\"CharUID\":\"0\"}]}]}";
                Equal("True", f.Contains(want).ToString());
                // A team kept from before is renumbered as the file is rewritten.
                var old = "{\"Decks\":[{\"At\":\"2026-12-22T12:00:00Z\",\"League\":\"9\",\"Player\":\"b\"," + deck.Substring(1) + "]}";
                f = RankedFiles.Decks(old, deck, "9", "a", now);
                Equal("False False 3", $"{f.Contains("900000")} {f.Contains("ServerGroupUID")} {f.Split(new[] { want }, StringSplitOptions.None).Length}");
            });

            Case("a login empties the journal and writes the snapshot", dir =>
            {
                var journal = Path.Combine(dir, "equip-events.ndjson");
                var snapshot = Path.Combine(dir, "user_item.json");
                File.WriteAllText(journal, "{\"seq\":1}\n");
                File.WriteAllText(snapshot, "old");
                CaptureFiles.WriteLogin(journal, snapshot, "new", m => throw new Exception(m));
                Equal("", File.ReadAllText(journal));
                Equal("new", File.ReadAllText(snapshot));
            });

            Case("two ranked teams at once: neither is given, the next one is", dir =>
            {
                Func<int, string> of = d => "{\"RankingUserDeckData\":{\"Damage\":" + d + "}}";
                var a = new RankedFiles.Answers();
                a.Seen("p", of(1));
                Equal(of(1), a.Take("p"));
                Equal("", a.Take("p") ?? "");
                a.Seen("p", of(1));
                a.Seen("p", of(2));
                Equal("", a.Take("p") ?? "");
                Equal("", a.Take("p") ?? "");
                a.Seen("p", "{\"Error\":3}");
                a.Seen("p", of(3));
                a.Seen("other", "{\"RankingList\":[]}");
                Equal(of(3), a.Take("p"));
                Equal("{\"RankingList\":[]}", a.Take("other"));
            });

            Case("a gain is journaled without the other players of its response", dir =>
            {
                var res = "{\n  \"PVPRanking\": {\"UserUID\":\"555001\"}, \"PVPMatchInfo\": {\"MatchList\":[{\"UserUID\":\"555002\",\"HeroName\":\"Someone\"}]},"
                    + "\"Asset_0\": 12345678901, \"UseItemList\": null, \"RewardList\": [{\"RewardType\":0,\"ItemList\":[{\"ItemUID\":\"6124885095\",\"At\":\"2026-12-27T10:00:00.000Z\",\"Rate\":0.10}]}]}";
                Equal("{\"Asset_0\":12345678901,\"UseItemList\":null,\"RewardList\":[{\"RewardType\":0,\"ItemList\":[{\"ItemUID\":\"6124885095\",\"At\":\"2026-12-27T10:00:00.000Z\",\"Rate\":0.10}]}]}", JournalFields.Keep(res));
            });

            Case("the client's teams: a change the game doesn't send is journaled once it holds", dir =>
            {
                var t0 = new DateTime(2026, 12, 27, 13, 18, 0, DateTimeKind.Utc);
                var decks = new Decks { CharacterDeckList = new List<Deck> { new Deck(1, 2, 3, 4), new Deck(5, 0, 0, 0) } };
                Func<double, string> at = s => TeamFollow.Take(() => decks, t0.AddSeconds(s))?.ToString(Newtonsoft.Json.Formatting.None) ?? "";
                Func<int, string, string> line = (num, heroes) => "{\"DeckList\":[{\"Num\":" + num + ",\"CharList\":[" + heroes + "],\"BattlePower\":";

                // Not logged in: nothing is read.
                Equal("", TeamFollow.Take(() => throw new Exception("read"), t0)?.ToString() ?? "");
                TeamFollow.Loaded(decks);
                Equal("", at(0));

                // Hero by hero: only the team that stays.
                decks.CharacterDeckList[0] = new Deck(1, 0, 3, 4);
                Equal("", at(1));
                decks.CharacterDeckList[0] = new Deck(1, 9, 3, 4);
                Equal("", at(2) + at(3) + at(4));
                Equal(line(0, "\"1\",\"9\",\"3\",\"4\"") + "17}]}", at(5));
                Equal("", at(6) + at(20));

                // Undone before it holds, then sent by the game itself.
                decks.CharacterDeckList[0] = new Deck(4, 9, 3, 1);
                Equal("", at(21) + at(22));
                decks.CharacterDeckList[0] = new Deck(1, 9, 3, 4);
                Equal("", at(23) + at(30));
                decks.CharacterDeckList[1] = new Deck(5, 6, 0, 0);
                Equal("", at(31));
                TeamFollow.Sent(JArray.Parse("[{\"Num\":1,\"DeckName\":\"\",\"CharList\":[\"5\",\"6\",\"\",\"0\"]}]"));
                Equal("", at(32) + at(40));

                // A friend's hero is no change; with another one, their place is empty.
                decks.CharacterDeckList[1] = new Deck(5, 6, 0, 77) { SupporterCharUID = 77 };
                Equal("", at(41) + at(50));
                decks.CharacterDeckList[1] = new Deck(5, 77, 8, 0) { SupporterCharUID = 77 };
                Equal("", at(51));
                Equal(line(1, "\"5\",\"0\",\"8\",\"0\"") + "13}]}", at(55));
                decks.CharacterDeckList[1] = new Deck(5, 0, 8, 0);
                Equal("", at(56) + at(60));

                // A team slot opened since the login.
                decks.CharacterDeckList.Add(new Deck(0, 0, 0, 0));
                Equal("", at(61) + at(65));
                decks.CharacterDeckList[2] = new Deck(0, 2, 0, 0);
                Equal("", at(66));
                Equal(line(2, "\"0\",\"2\",\"0\",\"0\"") + "2}]}", at(70));

                // Logged out, then in again with other teams: those are the start.
                decks.CharacterDeckList.Clear();
                Equal("", at(71));
                decks.CharacterDeckList.Add(new Deck(7, 7, 7, 7));
                Equal("", at(72) + at(80));
                TeamFollow.Loaded(decks);
                Equal("", at(81) + at(90));

                // A read that fails: off until the next login.
                decks.CharacterDeckList[0] = new Deck(1, 2, 3, 4);
                try { TeamFollow.Take(() => throw new Exception("read"), t0.AddSeconds(91)); throw new Exception("not thrown"); }
                catch (Exception e) when (e.Message == "read") { TeamFollow.Stop(); }
                Equal("", TeamFollow.Take(() => throw new Exception("read again"), t0.AddSeconds(95))?.ToString() ?? "");
                TeamFollow.Loaded(decks);
                decks.CharacterDeckList[0] = new Deck(1, 2, 3, 9);
                Equal("", at(96));
                Equal(line(0, "\"1\",\"2\",\"3\",\"9\"") + "15}]}", at(100));
            });

            Case("the client's teams: a name the game changed is told", dir =>
            {
                Equal("", string.Join(",", TeamFollow.Missing(typeof(Decks))));
                Equal("Hero.CharacterDeckList", string.Join(",", TeamFollow.Missing(typeof(Hero))));
                Equal("Hero.MemberList,Hero.SupporterCharUID", string.Join(",", TeamFollow.Missing(typeof(RenamedDecks))));
                try { TeamFollow.Loaded(new Hero()); throw new Exception("not thrown"); }
                catch (MissingMemberException) { }
                TeamFollow.Stop();
            });

            Case("a journal held for a moment is emptied once it is free", dir =>
            {
                var journal = Path.Combine(dir, "equip-events.ndjson");
                var snapshot = Path.Combine(dir, "user_item.json");
                File.WriteAllText(journal, "{\"seq\":1}\n");
                var held = Hold(journal, 300);
                CaptureFiles.WriteLogin(journal, snapshot, "new", m => throw new Exception(m));
                held.Wait();
                Equal("", File.ReadAllText(journal));
                Equal("new", File.ReadAllText(snapshot));
            });

            Case("a journal held for good doesn't cost the snapshot", dir =>
            {
                var journal = Path.Combine(dir, "equip-events.ndjson");
                var snapshot = Path.Combine(dir, "user_item.json");
                File.WriteAllText(snapshot, "old");
                string warning = null;
                using (new FileStream(journal, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None))
                    CaptureFiles.WriteLogin(journal, snapshot, "new", m => warning = m);
                Equal("new", File.ReadAllText(snapshot));
                if (warning == null) throw new Exception("no warning");
            });

            Case("a line waits for its file and is written once", dir =>
            {
                var journal = Path.Combine(dir, "equip-events.ndjson");
                var held = Hold(journal, 300);
                CaptureFiles.Append(journal, "a\n");
                held.Wait();
                CaptureFiles.Append(journal, "b\n");
                Equal("a\nb\n", File.ReadAllText(journal));
            });

            return _failed == 0 ? 0 : 1;
        }
    }
}
