using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text;
using System.Threading;
using BepInEx;
using BepInEx.Configuration;
using BepInEx.Logging;
using HarmonyLib;
using Newtonsoft.Json;
using Newtonsoft.Json.Linq;

namespace GearSolverCapture
{
    /// <summary>
    /// Gear Solver capture source for the OUTERPLANE Steam client.
    ///
    /// The game talks to its servers through <c>CWebManager</c> (BestHTTP/2 +
    /// a repeating-key XOR on the body). Two hooks, both read-only, plus one
    /// per gesture whose response doesn't name the pieces (3):
    ///
    ///  1. <c>CWebManager.Log2InternalWeb(string message, string cmd, bool request)</c>
    ///     — an empty logging stub the devs left in, called on every successful
    ///     response with the DECRYPTED JSON and the request path ("/user/item").
    ///     That's the primary hook: exact path → exact file name.
    ///  2. <c>CWebManager.DecryptMsg(string)</c> — the static decoder every
    ///     response goes through. Fallback only: if hook 1 never fires (the stub
    ///     is tiny and Mono's JIT may inline it into its caller), we identify the
    ///     payload by its top-level keys instead of the path.
    ///  3. <c>CWebRES_ItemSell.OnApply(CWebRequestBase _req)</c>,
    ///     <c>CWebRES_ItemDissolve.OnApply</c>, <c>CWebRES_ItemLock.OnApply</c>
    ///     and <c>CWebRES_ItemGemMerge.OnApply</c>
    ///     — a sale only returns the new gold, a dissolve the materials it gave,
    ///     a lock toggle nothing and a gem merge not the stacks it consumed: the
    ///     client applies its own REQUEST
    ///     (<c>CWebREQ_ItemSell.ItemList</c>, <c>CWebREQ_ItemDissolve.ItemList</c>,
    ///     <c>CWebREQ_ItemLock.ItemUID</c> / <c>IsLock</c>,
    ///     <c>CWebREQ_ItemGemMerge.ItemUIDList</c> / <c>IsSingle</c>). Hook 1 can't see
    ///     it: its <c>request == true</c> call only exists on the coroutine
    ///     request path, and these gestures go
    ///     through the callback one (<c>CNetwork.Request(req, callback)</c>).
    ///     <c>OnApply</c> runs on success only, right after hook 1 saw the
    ///     response, on both paths.
    ///
    /// Nothing is modified, nothing is sent: the postfixes copy a string to disk
    /// and return. Every hook body is wrapped so a plugin bug can never bubble
    /// into the game's network callback.
    ///
    /// Output: <c>user_item.json</c>,
    /// <c>user_character.json</c>, … plus a <c>.captured</c> sentinel once the
    /// inventory landed, an <c>equip-events.ndjson</c> journal of the gear moves,
    /// gem, substat and upgrade changes, sales, dissolves, lock toggles and gem merges made in-game
    /// since the last <c>/user/item</c>,
    /// unknown endpoints under
    /// <c>_unknown/</c> when asked to, and a <c>.steam-plugin.json</c> heartbeat the desktop
    /// app reads to show "plugin live".
    /// </summary>
    [BepInPlugin(Id, Name, Version)]
    public sealed class Plugin : BaseUnityPlugin
    {
        public const string Id = "outerpedia.gearsolver.capture";
        public const string Name = "Gear Solver Capture";
        public const string Version = "0.10.5";

        internal static ManualLogSource Log;

        private void Awake()
        {
            Log = Logger;
            var enabled = Config.Bind("Capture", "Enabled", true,
                "Write decoded game responses to OutDir. Off = the plugin loads but does nothing.");
            var outDir = Config.Bind("Capture", "OutDir", "",
                "Folder where the decoded snapshots are written (user_item.json, user_character.json, ...). " +
                "Empty = %APPDATA%\\Outerpedia Gear Solver\\capture-out. The Gear Solver app fills this in when it installs the plugin.");
            // A key of its own since 0.8.0: the former one, KeepUnknown, was on by
            // default and BepInEx wrote it in every player's config.
            var keepUnused = Config.Bind("Capture", "KeepUnusedResponses", false,
                "For development. Also keep the game responses Gear Solver doesn't use, under OutDir/_unknown/. " +
                "They hold private data (friends, mail, purchases): don't share that folder.");

            // 0.10.0: what turns a ranked player's id into a code. Random, made
            // once, never sent anywhere.
            var rankingKey = Config.Bind("Capture", "RankingKey", "",
                "Made by the plugin. Turns the ids of the ranked World Boss players into codes, so that no id is written. " +
                "Emptied, a new one is made and the players hidden in Gear Solver show again.");
            if (rankingKey.Value.Length == 0) rankingKey.Value = Guid.NewGuid().ToString("N");

            if (!enabled.Value)
            {
                Log.LogInfo($"{Name} {Version} — disabled by config.");
                return;
            }

            string dir;
            try
            {
                dir = Sink.ResolveOutDir(outDir.Value);
                Directory.CreateDirectory(dir);
            }
            catch (Exception e)
            {
                Log.LogError($"cannot create OutDir '{outDir.Value}': {e.Message} — capture disabled.");
                return;
            }

            Sink.Init(dir, keepUnused.Value, rankingKey.Value);
            var hooked = false;
            try { hooked = Hooks.Apply(); }
            catch (Exception e) { Log.LogError($"hooks: {e}"); }
            // After the hooks: the heartbeat says whether they took.
            Sink.Started(hooked);
            Log.LogInfo($"{Name} {Version} — writing to {dir}");
        }

        /// <summary>Unity main thread, every frame: the client's teams change there.</summary>
        private void Update() => Hooks.FollowTeams();
    }

    /// <summary>Harmony patches. Reflection by name (no compile-time reference
    /// to Assembly-CSharp) so a renamed method logs an error instead of
    /// throwing a TypeLoadException and taking the plugin down.</summary>
    internal static class Hooks
    {
        /// <summary>True once Log2InternalWeb has fired at least once — from
        /// then on the shape-based fallback stays silent.</summary>
        internal static volatile bool PathHookFired;

        /// <summary>Request fields the OnApply hooks copy (null = not hooked).</summary>
        private static PropertyInfo _sellItemList, _dissolveItemList, _lockItemUID, _lockIsLock, _gemMergeItemUIDList, _gemMergeIsSingle;
        /// <summary>Request members of the 0.6.0 hooks: a property or a field
        /// (<c>CWebREQ_ItemPrismChangeOption.ItemUID</c> is a field).</summary>
        private static Func<object, object> _giftID, _giftLevel, _giftCharID, _prismChangeItemUID,
            _presetType, _presetNum, _presetName, _presetItemList, _presetFavorites, _presetIsLock, _presetDeleteType, _presetDeleteNum, _deckList, _presetOrderType, _presetOrderList, _riftDungeon, _riftDeck,
            _rankingLeague, _rankedLeague, _rankedServer, _rankedPlayer;
        /// <summary><c>CWebREQ_ItemPresetOrderUpdate</c>, what the shared OnApply is filtered on.</summary>
        private static Type _presetOrderRequest;
        /// <summary><c>CWebREQ_WorldBossGetUserDeck</c>, same.</summary>
        private static Type _rankedRequest;

        /// <summary>False when no response can be read any more (the game
        /// changed): the app then says the capture is broken.</summary>
        public static bool Apply()
        {
            var harmony = new Harmony(Plugin.Id);
            var mgr = AccessTools.TypeByName("CWebManager");
            if (mgr == null)
            {
                Plugin.Log.LogError("CWebManager not found — the game changed; capture disabled.");
                return false;
            }

            var log2 = AccessTools.Method(mgr, "Log2InternalWeb", new[] { typeof(string), typeof(string), typeof(bool) });
            if (log2 != null)
            {
                harmony.Patch(log2, postfix: new HarmonyMethod(typeof(Hooks), nameof(AfterLog2InternalWeb)));
                Plugin.Log.LogInfo("hooked CWebManager.Log2InternalWeb (path-aware).");
            }
            else Plugin.Log.LogWarning("CWebManager.Log2InternalWeb not found — relying on the DecryptMsg fallback.");

            var decrypt = AccessTools.Method(mgr, "DecryptMsg", new[] { typeof(string) });
            if (decrypt != null)
            {
                harmony.Patch(decrypt, postfix: new HarmonyMethod(typeof(Hooks), nameof(AfterDecryptMsg)));
                Plugin.Log.LogInfo("hooked CWebManager.DecryptMsg (shape fallback).");
            }
            else if (log2 == null)
            {
                Plugin.Log.LogError("neither hook target exists — capture disabled.");
            }

            _sellItemList = RequestProperty("CWebREQ_ItemSell", "ItemList");
            if (!HookOnApply(harmony, "CWebRES_ItemSell", "/item/sell", nameof(AfterItemSellApply), _sellItemList != null)) _sellItemList = null;
            _dissolveItemList = RequestProperty("CWebREQ_ItemDissolve", "ItemList");
            if (!HookOnApply(harmony, "CWebRES_ItemDissolve", "/item/dissolve", nameof(AfterItemDissolveApply), _dissolveItemList != null))
                _dissolveItemList = null;
            _lockItemUID = RequestProperty("CWebREQ_ItemLock", "ItemUID");
            _lockIsLock = RequestProperty("CWebREQ_ItemLock", "IsLock");
            if (!HookOnApply(harmony, "CWebRES_ItemLock", "/item/lock", nameof(AfterItemLockApply), _lockItemUID != null && _lockIsLock != null))
                _lockItemUID = _lockIsLock = null;
            _gemMergeItemUIDList = RequestProperty("CWebREQ_ItemGemMerge", "ItemUIDList");
            _gemMergeIsSingle = RequestProperty("CWebREQ_ItemGemMerge", "IsSingle");
            if (!HookOnApply(harmony, "CWebRES_ItemGemMerge", "/item/gemMerge", nameof(AfterItemGemMergeApply),
                    _gemMergeItemUIDList != null && _gemMergeIsSingle != null))
                _gemMergeItemUIDList = _gemMergeIsSingle = null;

            // 0.6.0: Personal Gift and geas levels, a prism changed into
            // nothing, presets edited in game — the response doesn't say what
            // changed, the request does.
            _giftID = RequestMember("CWebREQ_GiftEnchant", "GiftID");
            _giftLevel = RequestMember("CWebREQ_GiftEnchant", "Level");
            _giftCharID = RequestMember("CWebREQ_GiftEnchant", "CharID");
            if (!HookOnApply(harmony, "CWebRES_GiftEnchant", "/gift/enchant", nameof(AfterGiftEnchantApply),
                    _giftID != null && _giftLevel != null && _giftCharID != null))
                _giftID = _giftLevel = _giftCharID = null;
            _prismChangeItemUID = RequestMember("CWebREQ_ItemPrismChangeOption", "ItemUID");
            if (!HookOnApply(harmony, "CWebRES_ItemPrismChangeOption", "/item/prismChangeOption", nameof(AfterPrismChangeOptionApply),
                    _prismChangeItemUID != null))
                _prismChangeItemUID = null;
            _presetType = RequestMember("CWebREQ_ItemPresetUpdate", "PresetType");
            _presetNum = RequestMember("CWebREQ_ItemPresetUpdate", "Num");
            _presetName = RequestMember("CWebREQ_ItemPresetUpdate", "Name");
            _presetItemList = RequestMember("CWebREQ_ItemPresetUpdate", "ItemList");
            _presetFavorites = RequestMember("CWebREQ_ItemPresetUpdate", "IsFavorites");
            _presetIsLock = RequestMember("CWebREQ_ItemPresetUpdate", "IsLock");
            if (!HookOnApply(harmony, "CWebRES_ItemPresetUpdate", "/item/presetUpdate", nameof(AfterPresetUpdateApply),
                    _presetType != null && _presetNum != null && _presetName != null && _presetItemList != null && _presetFavorites != null && _presetIsLock != null))
                _presetType = _presetNum = _presetName = _presetItemList = _presetFavorites = _presetIsLock = null;
            _presetDeleteType = RequestMember("CWebREQ_ItemPresetDelete", "PresetType");
            _presetDeleteNum = RequestMember("CWebREQ_ItemPresetDelete", "Num");
            if (!HookOnApply(harmony, "CWebRES_ItemPresetDelete", "/item/presetDelete", nameof(AfterPresetDeleteApply),
                    _presetDeleteType != null && _presetDeleteNum != null))
                _presetDeleteType = _presetDeleteNum = null;

            // 0.7.0: the preparation screen's teams. The response is empty, the
            // request carries the teams that changed (whole: name, heroes, CP).
            _deckList = RequestMember("CWebREQ_UserDeckUpdate", "DeckList");
            if (!HookOnApply(harmony, "CWebRES_UserDeckUpdate", "/user/deckUpdate", nameof(AfterUserDeckUpdateApply), _deckList != null))
                _deckList = null;

            // 0.10.5: those teams read in the client, for the changes it never
            // sends (TeamFollow). From the login's teams on.
            HookTeams(harmony);

            // 0.8.0: the presets' order. The response has no OnApply of its
            // own: the client calls the base class's, empty and virtual, with
            // the request. It runs for every response without an override, so
            // the postfix looks at the request's type first.
            _presetOrderRequest = AccessTools.TypeByName("CWebREQ_ItemPresetOrderUpdate");
            _presetOrderType = RequestMember("CWebREQ_ItemPresetOrderUpdate", "PresetType");
            _presetOrderList = RequestMember("CWebREQ_ItemPresetOrderUpdate", "PresetOrderList");
            if (!HookOnApply(harmony, "CWebResponseBase", "/item/presetOrderUpdate", nameof(AfterBaseApply),
                    _presetOrderType != null && _presetOrderList != null))
                _presetOrderRequest = null;

            // 0.9.0: the team sent into a Chaos Rift wave. The response only
            // has the fight's draw; the request says the boss and the team.
            _riftDungeon = RequestMember("CWebREQ_ChaosRiftWaveStart", "DungeonID");
            _riftDeck = RequestMember("CWebREQ_ChaosRiftWaveStart", "Deck");
            if (!HookOnApply(harmony, "CWebRES_ChaosRiftWaveStart", Sink.RiftWaveStart, nameof(AfterRiftWaveStartApply), _riftDungeon != null && _riftDeck != null))
                _riftDungeon = _riftDeck = null;

            // 0.10.0: the World Boss ranking and the teams opened in it. The
            // answers don't say the league, nor whose team it is; the requests
            // do. A team's answer has no OnApply of its own (as the presets' order).
            _rankingLeague = RequestMember("CWebREQ_WorldBossRankingList", "LeagueID");
            if (!HookOnApply(harmony, "CWebRES_WorldBossRankingList", Sink.WorldBossRanking, nameof(AfterWorldBossRankingApply), _rankingLeague != null))
                _rankingLeague = null;
            _rankedRequest = AccessTools.TypeByName("CWebREQ_WorldBossGetUserDeck");
            _rankedLeague = RequestMember("CWebREQ_WorldBossGetUserDeck", "LeagueID");
            _rankedServer = RequestMember("CWebREQ_WorldBossGetUserDeck", "SelectServerGroupUID");
            _rankedPlayer = RequestMember("CWebREQ_WorldBossGetUserDeck", "SelectUserUID");
            if (!HookOnApply(harmony, "CWebResponseBase", Sink.WorldBossRanked, nameof(AfterRankedDeckApply),
                    _rankedLeague != null && _rankedServer != null && _rankedPlayer != null))
                _rankedRequest = null;
            return log2 != null || decrypt != null;
        }

        /// <summary><c>CPlayer.Deck</c>; null = the teams aren't followed.</summary>
        private static PropertyInfo _playerDecks;

        private static void HookTeams(Harmony harmony)
        {
            try
            {
                var player = AccessTools.TypeByName("CPlayer");
                var answer = AccessTools.TypeByName("CWebRES_UserCharacter");
                var decks = player == null ? null : AccessTools.Property(player, "Deck");
                var apply = answer == null ? null : AccessTools.DeclaredMethod(answer, "OnApply");
                var missing = decks == null ? new List<string> { "CPlayer.Deck" } : TeamFollow.Missing(decks.PropertyType);
                if (apply == null) missing.Add("CWebRES_UserCharacter.OnApply");
                if (missing.Count > 0)
                {
                    Plugin.Log.LogWarning($"the game changed, {string.Join(", ", missing)} not found: a team it doesn't send itself won't reach the app.");
                    return;
                }
                harmony.Patch(apply, postfix: new HarmonyMethod(typeof(Hooks), nameof(AfterUserCharacterApply)));
                _playerDecks = decks;
                Plugin.Log.LogInfo("the client's teams are followed.");
            }
            catch (Exception e)
            {
                Plugin.Log.LogWarning($"teams hook: {e.Message}");
            }
        }

        private static void AfterUserCharacterApply()
        {
            try { TeamFollow.Loaded(_playerDecks?.GetValue(null, null)); }
            catch (Exception e) { TeamsFailed(e); }
        }

        /// <summary>Every frame; one time comparison, but once a second.</summary>
        internal static void FollowTeams()
        {
            if (_playerDecks == null) return;
            try
            {
                var teams = TeamFollow.Take(() => _playerDecks.GetValue(null, null), DateTime.UtcNow);
                if (teams != null) Sink.CaptureRequest("/user/deckUpdate", teams);
            }
            catch (Exception e) { TeamsFailed(e); }
        }

        /// <summary>Off until the next login: one line in the log, not one a second.</summary>
        private static void TeamsFailed(Exception e)
        {
            TeamFollow.Stop();
            Plugin.Log.LogError($"the client's teams can't be read, not followed until the next login: {e}");
        }

        /// <summary>A request property, or a field when there is no such
        /// property; null when neither exists.</summary>
        private static Func<object, object> RequestMember(string type, string name)
        {
            var t = AccessTools.TypeByName(type);
            if (t == null) return null;
            // Plain reflection for the property: AccessTools.Property logs a
            // warning when it finds none, and a field is a normal case here.
            var prop = t.GetProperty(name, AccessTools.all);
            if (prop != null) return o => prop.GetValue(o, null);
            var field = AccessTools.Field(t, name);
            if (field != null) return o => field.GetValue(o);
            return null;
        }

        private static PropertyInfo RequestProperty(string type, string name)
        {
            var t = AccessTools.TypeByName(type);
            return t == null ? null : AccessTools.Property(t, name);
        }

        /// <summary>Postfix on <c>resType.OnApply</c> and route <c>path</c>'s
        /// responses to the request journal. Anything missing (the game
        /// changed) logs a warning and leaves the path out: no line at all.</summary>
        private static bool HookOnApply(Harmony harmony, string resType, string path, string postfix, bool requestOk)
        {
            try
            {
                var t = AccessTools.TypeByName(resType);
                var apply = t == null ? null : AccessTools.DeclaredMethod(t, "OnApply");
                if (apply == null || !requestOk)
                {
                    Plugin.Log.LogWarning($"{resType}.OnApply or its request fields not found — the game changed; {path} not journaled.");
                    return false;
                }
                harmony.Patch(apply, postfix: new HarmonyMethod(typeof(Hooks), postfix));
                Sink.TrackRequest(path);
                Plugin.Log.LogInfo($"hooked {resType}.OnApply ({path}, with its request).");
                return true;
            }
            catch (Exception e)
            {
                Plugin.Log.LogWarning($"{resType}.OnApply hook: {e.Message} — {path} not journaled.");
                return false;
            }
        }

        // Parameters are bound by position (__0, __1…), never by the client's names:
        // they change from one class to the next (OnApply has _req, _Req, _reqBase
        // and request), and a wrong one only fails in game.
        // Checked by apps/desktop/test/plugin-hooks.test.ts.
        // Here: message, cmd, request.
        private static void AfterLog2InternalWeb(string __0, string __1, bool __2)
        {
            try
            {
                if (__2) return;          // outgoing payload — we only want responses
                PathHookFired = true;
                Sink.Capture(__1, __0);
            }
            catch (Exception e)
            {
                Plugin.Log.LogError($"Log2InternalWeb hook: {e}");
            }
        }

        // Only the request's fields are copied here; the line is built on the
        // writer thread.
        private static void AfterItemSellApply(object __0)
        {
            try
            {
                var list = _sellItemList.GetValue(__0, null) as IEnumerable<string>;
                if (list == null) return;
                Sink.CaptureRequest("/item/sell", new { ItemList = new List<string>(list) });
            }
            catch (Exception e)
            {
                Plugin.Log.LogError($"ItemSell.OnApply hook: {e}");
            }
        }

        private static void AfterItemDissolveApply(object __0)
        {
            try
            {
                var list = _dissolveItemList.GetValue(__0, null) as IEnumerable<string>;
                if (list == null) return;
                Sink.CaptureRequest("/item/dissolve", new { ItemList = new List<string>(list) });
            }
            catch (Exception e)
            {
                Plugin.Log.LogError($"ItemDissolve.OnApply hook: {e}");
            }
        }

        private static void AfterItemLockApply(object __0)
        {
            try
            {
                var uid = _lockItemUID.GetValue(__0, null) as string;
                var isLock = _lockIsLock.GetValue(__0, null);
                if (uid == null || !(isLock is bool)) return;
                Sink.CaptureRequest("/item/lock", new { ItemUID = uid, IsLock = (bool)isLock });
            }
            catch (Exception e)
            {
                Plugin.Log.LogError($"ItemLock.OnApply hook: {e}");
            }
        }

        private static void AfterItemGemMergeApply(object __0)
        {
            try
            {
                var list = _gemMergeItemUIDList.GetValue(__0, null) as IEnumerable<string>;
                var isSingle = _gemMergeIsSingle.GetValue(__0, null);
                if (list == null || !(isSingle is bool)) return;
                Sink.CaptureRequest("/item/gemMerge", new { ItemUIDList = new List<string>(list), IsSingle = (bool)isSingle });
            }
            catch (Exception e)
            {
                Plugin.Log.LogError($"ItemGemMerge.OnApply hook: {e}");
            }
        }

        private static void AfterGiftEnchantApply(object __0)
        {
            try
            {
                Sink.CaptureRequest("/gift/enchant", new
                {
                    GiftID = Convert.ToInt32(_giftID(__0)),
                    Level = Convert.ToInt32(_giftLevel(__0)),
                    CharID = Convert.ToInt32(_giftCharID(__0)),
                });
            }
            catch (Exception e)
            {
                Plugin.Log.LogError($"GiftEnchant.OnApply hook: {e}");
            }
        }

        private static void AfterPrismChangeOptionApply(object __0)
        {
            try
            {
                var uid = _prismChangeItemUID(__0) as string;
                if (uid == null) return;
                Sink.CaptureRequest("/item/prismChangeOption", new { ItemUID = uid });
            }
            catch (Exception e)
            {
                Plugin.Log.LogError($"ItemPrismChangeOption.OnApply hook: {e}");
            }
        }

        private static void AfterPresetUpdateApply(object __0)
        {
            try
            {
                var list = _presetItemList(__0) as IEnumerable<long>;
                if (list == null) return;
                Sink.CaptureRequest("/item/presetUpdate", new
                {
                    PresetType = Convert.ToInt32(_presetType(__0)),
                    Num = Convert.ToInt32(_presetNum(__0)),
                    Name = _presetName(__0) as string ?? "",
                    ItemList = new List<long>(list),
                    IsFavorites = Convert.ToInt32(_presetFavorites(__0)),
                    IsLock = Convert.ToInt32(_presetIsLock(__0)),
                });
            }
            catch (Exception e)
            {
                Plugin.Log.LogError($"ItemPresetUpdate.OnApply hook: {e}");
            }
        }

        private static void AfterPresetDeleteApply(object __0)
        {
            try
            {
                Sink.CaptureRequest("/item/presetDelete", new
                {
                    PresetType = Convert.ToInt32(_presetDeleteType(__0)),
                    Num = Convert.ToInt32(_presetDeleteNum(__0)),
                });
            }
            catch (Exception e)
            {
                Plugin.Log.LogError($"ItemPresetDelete.OnApply hook: {e}");
            }
        }

        /// <summary>Every response without an OnApply of its own ends here: one
        /// type comparison, nothing else, unless it is the presets' order.</summary>
        private static void AfterBaseApply(object __0)
        {
            if (__0 == null || __0.GetType() != _presetOrderRequest) return;
            try
            {
                var list = _presetOrderList(__0) as System.Collections.IEnumerable;
                if (list == null) return;
                // WSItemPresetOrderData { PresetType, SortOrder: [{ Num, SortOrder }] }:
                // the whole order, copied now. The inner type is always 0 in the
                // client, the request's own says which list it is.
                Sink.CaptureRequest("/item/presetOrderUpdate", new
                {
                    PresetType = Convert.ToInt32(_presetOrderType(__0)),
                    PresetOrderList = JArray.FromObject(list),
                });
            }
            catch (Exception e)
            {
                Plugin.Log.LogError($"presetOrderUpdate hook: {e}");
            }
        }

        private static void AfterUserDeckUpdateApply(object __0)
        {
            try
            {
                var list = _deckList(__0) as System.Collections.IEnumerable;
                if (list == null) return;
                // WSDeckData, field by field (Num, BattlePower, DeckName,
                // CharList), copied now: the client may reuse the objects.
                var teams = JArray.FromObject(list);
                Sink.CaptureRequest("/user/deckUpdate", new { DeckList = teams });
                TeamFollow.Sent(teams);
            }
            catch (Exception e)
            {
                Plugin.Log.LogError($"UserDeckUpdate.OnApply hook: {e}");
            }
        }

        private static void AfterRiftWaveStartApply(object __0)
        {
            try
            {
                var deck = _riftDeck(__0);
                if (deck == null) return;
                // WSDeckData, copied now like the teams above.
                var team = JObject.FromObject(deck);
                if (!(team["CharList"] is JArray)) return;
                Sink.CaptureRiftRequest(Sink.RiftWaveStart, new { DungeonID = Convert.ToInt32(_riftDungeon(__0)), Deck = team });
            }
            catch (Exception e)
            {
                Plugin.Log.LogError($"ChaosRiftWaveStart.OnApply hook: {e}");
            }
        }

        private static void AfterWorldBossRankingApply(object __0)
        {
            try { Sink.CaptureRanking(Convert.ToString(_rankingLeague(__0))); }
            catch (Exception e) { Plugin.Log.LogError($"WorldBossRankingList.OnApply hook: {e}"); }
        }

        /// <summary>On the base class, like <see cref="AfterBaseApply"/>: one
        /// type comparison for every other response.</summary>
        private static void AfterRankedDeckApply(object __0)
        {
            if (__0 == null || __0.GetType() != _rankedRequest) return;
            try
            {
                // An enum in the client, a number in the ranking.
                var server = Convert.ToInt32(_rankedServer(__0)).ToString();
                Sink.CaptureRankedDeck(Convert.ToString(_rankedLeague(__0)), server, Convert.ToString(_rankedPlayer(__0)));
            }
            catch (Exception e) { Plugin.Log.LogError($"WorldBossGetUserDeck.OnApply hook: {e}"); }
        }

        private static void AfterDecryptMsg(string __result)
        {
            try
            {
                if (PathHookFired) return;
                Sink.CaptureByShape(__result);
            }
            catch (Exception e)
            {
                Plugin.Log.LogError($"DecryptMsg hook: {e}");
            }
        }
    }

    /// <summary>File writer. The hooks only enqueue (they run inside the game's
    /// main-thread network callback; a 5 MB inventory write would otherwise
    /// hitch a frame); ONE background thread drains the queue, so writes land
    /// in arrival order — two close /user/item responses can't swap and leave
    /// the older one on disk — and files are never interleaved.</summary>
    internal static class Sink
    {
        /// <summary>Exact response path → output basename.</summary>
        private static readonly Dictionary<string, string> Want = new Dictionary<string, string>(StringComparer.Ordinal)
        {
            { "/user/item", "user_item" },
            { "/user/character", "user_character" },
            { "/user/asset", "user_asset" },
            { "/user/info", "user_info" },
            { "/user/lobby", "user_lobby" },
            { "/user/etc", "user_etc" },
            { "/item/customInfo", "item_customInfo" },
            { "/archive/info", "user_archive" },
            { "/gift/info", "user_gift" },
        };

        /// <summary>The player's saved lineups (0.7.0): response path → output
        /// basename and the list that holds them. Written only when the response
        /// has that list: outside a World Boss season, for one, the response
        /// lacks it, and the last lineups seen stay. The World Boss teams of
        /// the ranked players the user opens (0.10.0) go by
        /// <see cref="CaptureRankedDeck"/>. Other players' teams elsewhere
        /// (<c>/singularity/getUserDeck</c>, <c>/dungeon/clearDeckInfo</c>) are
        /// left to <c>_unknown/</c>.</summary>
        private static readonly Dictionary<string, KeyValuePair<string, string>> Lineups = new Dictionary<string, KeyValuePair<string, string>>(StringComparer.Ordinal)
        {
            { "/singularity/info", new KeyValuePair<string, string>("lineups_singularity", "SingularitySaveDeckInfo") },
            { "/irregular/chase/saveDeckInfo", new KeyValuePair<string, string>("lineups_pursuit", "IrregularChaseSaveDeckList") },
            { "/worldBoss/info", new KeyValuePair<string, string>("lineups_world_boss", "WorldBossSaveDeckList") },
            { "/guild/raid/saveDeckInfo", new KeyValuePair<string, string>("lineups_guild_raid", "GuildRaidSaveDeck") },
        };

        /// <summary>The player's Chaos Rift (0.7.0): every answer that carries its
        /// state (draws, effects drawn, entries, Depths gauge), appended to
        /// <c>chaos_rift.ndjson</c>. <c>/chaosRift/info</c>, asked at the login and
        /// at the daily reset, starts the file again; the others are partial
        /// (<c>buy/entrance</c> has no draw), so the app folds them in order.</summary>
        private const string RiftInfo = "/chaosRift/info";
        private const string RiftFile = "chaos_rift.ndjson";
        /// <summary>A wave's start (0.9.0), kept with its request only:
        /// <c>{ at, path, req: { DungeonID, Deck } }</c>.</summary>
        public const string RiftWaveStart = "/chaosRift/wave/start";
        private static readonly HashSet<string> Rift = new HashSet<string>(StringComparer.Ordinal)
        {
            RiftInfo,
            "/chaosRift/buy/entrance",
            "/chaosRift/start",
            "/chaosRift/wave/finish",
            "/chaosRift/complete",
            "/chaosRift/depth/reward/reroll",
            "/chaosRift/depth/reward/confirm",
        };

        /// <summary>Gear changes made in-game. The game only sends <c>/user/item</c>
        /// at the lobby; the equip responses say which piece left or joined which
        /// hero, the gem / substat ones carry the whole updated item (and the gem
        /// item, for a removal or a reroll), the upgrade ones (enhance, reset,
        /// limit break, smelting, merge, craft, custom craft) the improved or
        /// created items and the new count of the stacks they consume. A team restored
        /// from Lineup Record (<c>/singularity/loadDeck</c>, <c>/worldBoss/loadDeck</c>,
        /// <c>/guild/raid/loadDeck</c>, <c>/irregular/chase/loadDeck</c>) re-equips
        /// several heroes at once: one equipAll per hero in <c>ItemEquipAllList</c>.
        /// A piece obtained (drop, sweep, gear recruit, mail, shop, event boss,
        /// Monad Gate) comes in the gesture's <c>RewardList</c> (or <c>GetItem</c>
        /// for the shop), with the ticket or item it consumed.
        /// They're appended to
        /// <c>equip-events.ndjson</c> (one line per response) and the desktop app
        /// folds them into <c>user_item.json</c>. Truncated whenever a full
        /// <c>/user/item</c> lands (the snapshot is the truth again).</summary>
        private static readonly HashSet<string> Journal = new HashSet<string>(StringComparer.Ordinal)
        {
            "/item/equip",
            "/item/equipAll",
            "/item/gemInsert",
            "/item/gemRemove",
            "/item/gemChangeOption",
            "/item/subOptionChange",
            "/item/enchant",
            "/item/enchantReset",
            "/item/breakLimit",
            "/item/smelting",
            "/item/smeltingReset",
            "/item/merge",
            "/item/craft",
            "/item/customCraft",
            "/singularity/loadDeck",
            "/worldBoss/loadDeck",
            "/guild/raid/loadDeck",
            "/irregular/chase/loadDeck",
            "/dungeon/complete",
            "/dungeon/useSweepTicket",
            "/recruit/equip/recruit",
            "/mail/getItem",
            "/event/boss/reward",
            "/monadGate/route/complete",
            "/shop/buy",
            // 0.6.0: the rest of the gear (special enhance, Singularity, Chaos
            // options, prisms), boxes opened, consumables sold — and the heroes:
            // their responses carry the whole hero (`Character`), the new
            // counts of the stacks and the gold (`Asset_0`), folded into
            // user_character.json and user_asset.json as well.
            "/item/enchantSpecial",
            "/item/singularity/enchant",
            "/item/singularity/stepUp",
            "/item/singularity/optionChange",
            "/item/singularity/optionConfirm",
            "/item/chaosItemOptionChange",
            "/item/prismInsert",
            "/item/prismMerge",
            "/item/useBox",
            "/item/sell/consumable",
            "/character/levelup",
            "/character/levelExtend",
            "/character/skillEnchant",
            "/character/transcendent",
            "/character/trustEnchant",
            "/character/pieceTransform",
            // 0.10.3: a hero obtained for its pieces, whole, and the pieces left.
            "/character/summon",
            // 0.7.0: an affinity gift (the hero, in CharData).
            "/character/interactionGift",
            // Geas reset: the response alone (CWebREQ_GiftRestore has no field).
            "/gift/restore",
            // 0.8.0: a World Boss run gives in GradeRewardList and
            // ClearRewardList, which HasReward doesn't look for.
            "/worldBoss/complete",
        };
        private const string JournalFile = "equip-events.ndjson";

        /// <summary>Gestures journaled WITH the client's request, one line per
        /// gesture written by the OnApply hook (<c>{ seq, at, path, req, res }</c>):
        /// <c>/item/sell</c>, <c>/item/dissolve</c>, <c>/item/lock</c>, <c>/item/gemMerge</c> (filled by <see cref="TrackRequest"/>
        /// for each hook that took). Their response alone writes nothing: it is
        /// kept for the next line of its path. Never in <see cref="Journal"/>.</summary>
        private static readonly HashSet<string> WithRequest = new HashSet<string>(StringComparer.Ordinal);
        /// <summary>Last response per <see cref="WithRequest"/> path, taken by
        /// the next line (writer thread only).</summary>
        private static readonly Dictionary<string, string> LastRes = new Dictionary<string, string>(StringComparer.Ordinal);

        /// <summary>Login / heartbeat noise never worth keeping.</summary>
        private static readonly string[] IgnorePrefixes = { "/account/", "/server/" };

        private static readonly BlockingCollection<Action> Writes = new BlockingCollection<Action>();
        private static readonly HashSet<string> SeenPaths = new HashSet<string>(StringComparer.Ordinal);
        private static readonly Dictionary<string, int> LastHash = new Dictionary<string, int>(StringComparer.Ordinal);
        private static string _dir;
        private static bool _keepUnknown;
        private static readonly string StartedAt = DateTime.UtcNow.ToString("o");
        private static int _captures;
        private static string _lastPath;
        private static string _lastAt;
        /// <summary>Journal line number, monotone for the life of the game
        /// process (writer thread only).</summary>
        private static long _seq;

        public static string ResolveOutDir(string configured)
        {
            var v = (configured ?? "").Trim();
            if (v.Length == 0)
            {
                v = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Outerpedia Gear Solver", "capture-out");
            }
            return Path.GetFullPath(Environment.ExpandEnvironmentVariables(v));
        }

        public static void Init(string dir, bool keepUnknown, string rankingKey)
        {
            _dir = dir;
            _keepUnknown = keepUnknown;
            _rankingKey = rankingKey;
            new Thread(Drain) { IsBackground = true, Name = "GearSolverCapture writer" }.Start();
        }

        /// <summary>First heartbeat, once the hooks were tried.</summary>
        public static void Started(bool hooked)
        {
            _hooked = hooked;
            Writes.Add(WriteHeartbeat);
        }
        private static volatile bool _hooked;

        /// <summary>The single writer: runs queued writes one by one, in the
        /// order the hooks enqueued them, for the life of the process.</summary>
        private static void Drain()
        {
            foreach (var write in Writes.GetConsumingEnumerable())
            {
                try { write(); }
                catch (Exception e) { Plugin.Log.LogError($"writer: {e.Message}"); }
            }
        }

        /// <summary>Path-aware capture (primary hook).</summary>
        public static void Capture(string path, string json)
        {
            if (_dir == null || string.IsNullOrEmpty(json) || string.IsNullOrEmpty(path)) return;
            if (LooksEncrypted(json)) return;   // error branch hands us the raw {"msg":"<hex>"} body
            if (path[0] != '/') path = "/" + path;
            var q = path.IndexOf('?');
            if (q >= 0) path = path.Substring(0, q);

            if (WithRequest.Contains(path))
            {
                var rp = path;
                Writes.Add(() =>
                {
                    NoteSeen(rp);
                    if (rp == WorldBossRanking || rp == WorldBossRanked) RankedAnswers.Seen(rp, json);
                    else LastRes[rp] = json;
                });
                return;
            }

            if (Journal.Contains(path))
            {
                var jp = path;
                Writes.Add(() =>
                {
                    try
                    {
                        NoteSeen(jp);
                        AppendJournal(jp, json);
                    }
                    catch (Exception e)
                    {
                        Plugin.Log.LogError($"journal {jp}: {e.Message}");
                    }
                });
                return;
            }

            if (Rift.Contains(path))
            {
                var rift = path;
                Writes.Add(() =>
                {
                    try
                    {
                        NoteSeen(rift);
                        AppendRift(rift, json);
                        // The end of a Rift and a Depth reward give Chaos gear.
                        if (HasReward(json)) AppendJournal(rift, JournalFields.Keep(json));
                    }
                    catch (Exception e)
                    {
                        Plugin.Log.LogError($"write {rift}: {e.Message}");
                    }
                });
                return;
            }

            KeyValuePair<string, string> lineups;
            if (Lineups.TryGetValue(path, out lineups))
            {
                var lp = path;
                Writes.Add(() =>
                {
                    try
                    {
                        NoteSeen(lp);
                        if (TopLevelKeys(json, 64).Contains(lineups.Value)) WriteKnown(lineups.Key, json, lp);
                    }
                    catch (Exception e)
                    {
                        Plugin.Log.LogError($"write {lp}: {e.Message}");
                    }
                });
                return;
            }

            string name;
            if (!Want.TryGetValue(path, out name))
            {
                foreach (var p in IgnorePrefixes) if (path.StartsWith(p, StringComparison.Ordinal)) return;
                name = null;
            }
            var p2 = path;
            Writes.Add(() =>
            {
                try
                {
                    if (name != null || _keepUnknown) NoteSeen(p2);
                    if (name != null) { WriteKnown(name, json, p2); return; }
                    // Whatever the setting, and first: an unknown file that
                    // can't be written loses no gain.
                    if (HasReward(json)) AppendJournal(p2, JournalFields.Keep(json));
                    if (_keepUnknown) WriteUnknown(p2, json);
                }
                catch (Exception e)
                {
                    Plugin.Log.LogError($"write {p2}: {e.Message}");
                }
            });
        }

        /// <summary>Hooks set-up only (main thread, before any response).</summary>
        public static void TrackRequest(string path)
        {
            WithRequest.Add(path);
        }

        /// <summary>A sale, dissolve, lock or gem merge the client just applied: one journal line
        /// with its request and the response seen for it (<c>{}</c> if none).</summary>
        public static void CaptureRequest(string path, object req)
        {
            if (_dir == null) return;
            Writes.Add(() =>
            {
                try
                {
                    string res;
                    if (LastRes.TryGetValue(path, out res)) LastRes.Remove(path);
                    else res = "{}";
                    AppendJournal(path, res, JsonConvert.SerializeObject(req));
                }
                catch (Exception e)
                {
                    Plugin.Log.LogError($"journal {path}: {e.Message}");
                }
            });
        }

        /// <summary>The team sent into a Rift wave: one line of
        /// <see cref="RiftFile"/> with the request. The response (the fight's
        /// draw) is dropped.</summary>
        public static void CaptureRiftRequest(string path, object req)
        {
            if (_dir == null) return;
            Writes.Add(() =>
            {
                try
                {
                    LastRes.Remove(path);
                    AppendRift(path, JsonConvert.SerializeObject(req), "req");
                }
                catch (Exception e)
                {
                    Plugin.Log.LogError($"write {path}: {e.Message}");
                }
            });
        }

        public const string WorldBossRanking = "/worldBoss/rankingList";
        public const string WorldBossRanked = "/worldBoss/getUserDeck";
        private static string _rankingKey = "";
        /// <summary>Writer thread only.</summary>
        private static readonly RankedFiles.Answers RankedAnswers = new RankedFiles.Answers();

        /// <summary>The ranking of a league just read (<see cref="RankedFiles.Ranking"/>).</summary>
        public static void CaptureRanking(string league)
        {
            RankedWrite(WorldBossRanking, "lineups_world_boss_ranking",
                (current, res) => RankedFiles.Ranking(current, res, league, _rankingKey, DateTime.UtcNow));
        }

        /// <summary>The team of a ranked player the user just opened (<see cref="RankedFiles.Decks"/>).</summary>
        public static void CaptureRankedDeck(string league, string server, string userUid)
        {
            RankedWrite(WorldBossRanked, "lineups_world_boss_ranked",
                (current, res) => RankedFiles.Decks(current, res, league, RankedFiles.PlayerCode(_rankingKey, server, userUid), DateTime.UtcNow));
        }

        private static void RankedWrite(string path, string name, Func<string, string, string> update)
        {
            if (_dir == null) return;
            Writes.Add(() =>
            {
                try
                {
                    var res = RankedAnswers.Take(path);
                    if (res == null) return;
                    var file = Path.Combine(_dir, name + ".json");
                    var json = update(File.Exists(file) ? File.ReadAllText(file) : null, res);
                    if (json != null) WriteKnown(name, json, path);
                }
                catch (Exception e)
                {
                    Plugin.Log.LogError($"write {path}: {e.Message}");
                }
            });
        }

        /// <summary>Shape-based capture (fallback when the path hook is inlined
        /// away). Identifies the payload by its top-level keys.</summary>
        public static void CaptureByShape(string json)
        {
            if (_dir == null || string.IsNullOrEmpty(json) || json[0] != '{') return;
            Writes.Add(() =>
            {
                if (Hooks.PathHookFired) return;
                try
                {
                    var keys = TopLevelKeys(json, 16);
                    var name = NameByShape(keys);
                    if (name == null) return;
                    // DecryptMsg runs twice per response (CheckResponse + the
                    // callback) — skip an identical repeat.
                    int h = json.Length ^ json.GetHashCode();
                    int prev;
                    if (LastHash.TryGetValue(name, out prev) && prev == h) return;
                    LastHash[name] = h;
                    WriteKnown(name, json, "(shape)");
                }
                catch (Exception e)
                {
                    Plugin.Log.LogError($"shape write: {e.Message}");
                }
            });
        }

        // ---- helpers (all called on the writer thread) ----------------------

        private static void WriteKnown(string name, string json, string path)
        {
            var file = Path.Combine(_dir, name + ".json");
            // A login supersedes every gesture journaled before it: emptied at
            // its first snapshot (/user/info, then asset, character, item… —
            // always together), before any snapshot the app folds into is
            // rewritten, and again at /user/item as before 0.6.0.
            if (name == "user_info" || name == "user_item")
                CaptureFiles.WriteLogin(Path.Combine(_dir, JournalFile), file, json, m => Plugin.Log.LogWarning(m));
            else CaptureFiles.AtomicWrite(file, json);
            if (name == "user_item") CaptureFiles.AtomicWrite(Path.Combine(_dir, ".captured"), DateTime.UtcNow.ToString("o"));
            _captures++;
            _lastPath = path;
            _lastAt = DateTime.UtcNow.ToString("o");
            WriteHeartbeat();
            Plugin.Log.LogInfo($"{path} → {name}.json ({json.Length:N0} chars)");
        }

        /// <summary>One NDJSON line: <c>{"seq":n,"at":ISO,"path":…,"res":&lt;response&gt;}</c>,
        /// or <c>{…,"path":…,"req":&lt;request&gt;,"res":…}</c> for a
        /// <see cref="WithRequest"/> path (<paramref name="req"/> one-line JSON).
        /// The response is embedded as is (it's already JSON); re-serialized only
        /// if it spans several lines, which would break the one-line framing.</summary>
        private static void AppendJournal(string path, string json, string req = null)
        {
            if (json.IndexOf('\n') >= 0 || json.IndexOf('\r') >= 0) json = JToken.Parse(json).ToString(Formatting.None);
            var sb = new StringBuilder(json.Length + (req?.Length ?? 0) + 96);
            sb.Append("{\"seq\":").Append(++_seq)
              .Append(",\"at\":\"").Append(DateTime.UtcNow.ToString("o"))
              .Append("\",\"path\":").Append(JsonConvert.ToString(path));
            if (req != null) sb.Append(",\"req\":").Append(req);
            sb.Append(",\"res\":").Append(json)
              .Append("}\n");
            CaptureFiles.Append(Path.Combine(_dir, JournalFile), sb.ToString());
            _captures++;
            _lastPath = path;
            _lastAt = DateTime.UtcNow.ToString("o");
            WriteHeartbeat();
            Plugin.Log.LogInfo($"{path} → {JournalFile} #{_seq}");
        }

        /// <summary>One line of <see cref="RiftFile"/>: <c>{"at":ISO,"path":…,"res":…}</c>
        /// (<c>"req"</c> for a request), the first of the file for <see cref="RiftInfo"/>.</summary>
        private static void AppendRift(string path, string json, string field = "res")
        {
            if (json.IndexOf('\n') >= 0 || json.IndexOf('\r') >= 0) json = JToken.Parse(json).ToString(Formatting.None);
            var line = "{\"at\":\"" + DateTime.UtcNow.ToString("o") + "\",\"path\":" + JsonConvert.ToString(path) + ",\"" + field + "\":" + json + "}\n";
            var file = Path.Combine(_dir, RiftFile);
            if (path == RiftInfo) CaptureFiles.AtomicWrite(file, line);
            else CaptureFiles.Append(file, line);
            _captures++;
            _lastPath = path;
            _lastAt = DateTime.UtcNow.ToString("o");
            WriteHeartbeat();
            Plugin.Log.LogInfo($"{path} → {RiftFile}");
        }

        private static void WriteUnknown(string path, string json)
        {
            var dir = Path.Combine(_dir, "_unknown");
            Directory.CreateDirectory(dir);
            var safe = path.TrimStart('/').Replace('/', '_').Replace('.', '_');
            if (safe.Length == 0) safe = "root";
            CaptureFiles.AtomicWrite(Path.Combine(dir, safe + ".json"), json);
        }

        private static void NoteSeen(string path)
        {
            if (!SeenPaths.Add(path)) return;
            try { File.AppendAllText(Path.Combine(_dir, "seen-paths.log"), path + "\n"); } catch { /* cosmetic */ }
        }

        private static void WriteHeartbeat()
        {
            try
            {
                var sb = new StringBuilder(256);
                sb.Append("{\"version\":\"").Append(Plugin.Version)
                  .Append("\",\"pid\":").Append(Process.GetCurrentProcess().Id)
                  .Append(",\"startedAt\":\"").Append(StartedAt)
                  .Append("\",\"hooked\":").Append(_hooked ? "true" : "false")
                  .Append(",\"pathHook\":").Append(Hooks.PathHookFired ? "true" : "false")
                  .Append(",\"captures\":").Append(_captures)
                  .Append(",\"lastPath\":").Append(_lastPath == null ? "null" : JsonConvert.ToString(_lastPath))
                  .Append(",\"lastCaptureAt\":").Append(_lastAt == null ? "null" : "\"" + _lastAt + "\"")
                  .Append(",\"outDir\":").Append(JsonConvert.ToString(_dir))
                  .Append('}');
                CaptureFiles.AtomicWrite(Path.Combine(_dir, ".steam-plugin.json"), sb.ToString());
            }
            catch (Exception e)
            {
                Plugin.Log.LogWarning($"heartbeat: {e.Message}");
            }
        }

        private static bool LooksEncrypted(string s)
        {
            // {"msg":"<hex>"} — what CWebManager receives before DecryptMsg.
            return s.Length > 8 && s.StartsWith("{\"msg\":", StringComparison.Ordinal);
        }

        /// <summary>Whether a response outside <see cref="Journal"/> gives
        /// something (missions, passes, Pursuit Operation, Terminus Isle, the end
        /// of a Chaos Rift…): some sixty of the client's responses hand their
        /// <c>RewardList</c> to <c>CPlayer.SetRewardList</c>. Journaled for it, with
        /// the fields the app reads only (<see cref="JournalFields"/>), so the pieces and materials reach the app before the next login.</summary>
        private static bool HasReward(string json)
        {
            return json.IndexOf("\"RewardList\"", StringComparison.Ordinal) >= 0 && TopLevelKeys(json, 64).Contains("RewardList");
        }

        /// <summary>Depth-1 property names of a JSON object, streamed (no DOM).</summary>
        private static HashSet<string> TopLevelKeys(string json, int max)
        {
            var keys = new HashSet<string>(StringComparer.Ordinal);
            using (var r = new JsonTextReader(new StringReader(json)))
            {
                r.DateParseHandling = DateParseHandling.None;
                while (r.Read())
                {
                    if (r.TokenType == JsonToken.PropertyName && r.Depth == 1)
                    {
                        keys.Add((string)r.Value);
                        if (keys.Count >= max) break;
                        r.Skip();   // jump over the value — we only want the key ring
                    }
                }
            }
            return keys;
        }

        private static string NameByShape(HashSet<string> k)
        {
            if (k.Contains("PresetList") && k.Contains("ItemList")) return "user_item";
            if (k.Contains("SlotList") && k.Contains("CharList")) return "user_character";
            if (k.Contains("SupporterList") && k.Contains("ResetInfo")) return "user_info";
            if (k.Contains("ArchiveItemRewardInfo")) return "user_archive";
            // GiftList at depth 1 is in two responses: CWebRES_GiftInfo (the
            // player's geas, GiftList only) and CWebRES_PVPStart (the PvP
            // OPPONENT's, next to TicketData/CharList/ItemList). Only the first
            // is ours — PvP start would overwrite the player's geas otherwise.
            if (k.Contains("GiftList") && !k.Contains("TicketData") && !k.Contains("CharList") && !k.Contains("ItemList"))
                return "user_gift";
            if (k.Contains("LobbyList")) return "user_lobby";
            if (k.Contains("PersonalBuffInfo")) return "user_etc";
            if (k.Contains("ItemCustomData")) return "item_customInfo";
            if (k.Count == 1 && k.Contains("AssetList")) return "user_asset";
            return null;
        }
    }
}
