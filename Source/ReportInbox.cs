using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json;
using System.Threading.Tasks;
using HarmonyLib;
using Verse;

namespace TellTheModder;

/// <summary>
/// Remembers the reports of this player and shows news about them in the main menu.
/// A player who never sent a report causes no network traffic.
/// </summary>
internal static class ReportInbox
{
    internal sealed class Entry
    {
        /// <summary>Package id of the mod that got the report.</summary>
        public string Mod { get; set; }
        public long Id { get; set; }
        public string Key { get; set; }
        public DateTime Sent { get; set; }
        /// <summary>Number of the last answer that the player has seen.</summary>
        public long Read { get; set; }
        /// <summary>The last state that the player has seen.</summary>
        public string State { get; set; } = "received";
    }

    private const int MaxReports = 10, MaxDays = 120;
    private static string FilePath => Path.Combine(ReportMods.Folder, "sent.json");
    private static List<Entry> entries;
    private static Task<(List<Entry> Entries, Exception Mistake)> file;
    private static Task<List<(ReportMod, Entry, ReportStatus)>> check;

    internal static void Add(ReportMod mod, long id, string key)
    {
        Load();
        entries.Add(new Entry { Mod = mod.Id, Id = id, Key = key, Sent = DateTime.UtcNow });
        Save();
    }

    internal static void MarkRead(Entry entry, ReportStatus status)
    {
        entry.State = status.State;
        if (status.Messages.Count > 0) entry.Read = status.Messages.Max(m => m.Id);
        Save();
    }

    private static Task StartLoading()
    {
        string path = FilePath;
        return file ??= Task.Run(() => Read(path));
    }

    private static void Load()
    {
        if (entries != null) return;
        StartLoading();
        (entries, var mistake) = file.Result;
        if (mistake != null) Warn(mistake);
    }

    // Runs in another thread, so it uses nothing from the game.
    private static (List<Entry>, Exception) Read(string path)
    {
        List<Entry> read = [];
        Exception mistake = null;
        try
        {
            if (File.Exists(path)) read = JsonSerializer.Deserialize<List<Entry>>(File.ReadAllText(path)) ?? [];
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or JsonException) { mistake = e; }
        read.RemoveAll(entry => entry.Sent < DateTime.UtcNow.AddDays(-MaxDays));
        return ([.. read.GroupBy(entry => entry.Mod).SelectMany(group => group.TakeLast(MaxReports))], mistake);
    }

    private static void Save()
    {
        try
        {
            Directory.CreateDirectory(ReportMods.Folder);
            // A game that stops in the middle must not lose the list.
            File.WriteAllText(FilePath + ".new", JsonSerializer.Serialize(entries));
            File.Move(FilePath + ".new", FilePath, true);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { Warn(e); }
    }

    private static void Warn(Exception e) => Log.Warning($"{ReportMods.Prefix}The list of sent reports is not available. {e.Message}");

    // One server that does not answer must not hide the news of the others. The next start asks it again.
    private static async Task<List<(ReportMod, Entry, ReportStatus)>> Fetch(ReportMod mod, List<Entry> reports)
    {
        try
        {
            using var file = await ReportServer.Statuses(mod).ConfigureAwait(false);
            return reports.Select(entry => (mod, entry, status: Own(file.RootElement, entry.Key)))
                .Where(r => r.status != null && (r.status.State != r.entry.State || r.status.Messages.Any(m => m.Id > r.entry.Read))).ToList();
        }
        catch (Exception) { return []; }
    }

    // A report that this version cannot read must not hide the others.
    private static ReportStatus Own(JsonElement file, string key)
    {
        try { return ReportStatus.Find(file, key); }
        catch (Exception) { return null; }
    }

    private static async Task<List<(ReportMod, Entry, ReportStatus)>> FetchAll(List<(ReportMod Mod, List<Entry> Reports)> groups) =>
        [.. (await Task.WhenAll(groups.Select(group => Fetch(group.Mod, group.Reports))).ConfigureAwait(false)).SelectMany(news => news)];

    /// <summary>Asks once for each start of the game. The patch runs only in the main menu, so a colony pays nothing.</summary>
    [HarmonyPatch(typeof(UIRoot_Entry), nameof(UIRoot_Entry.UIRootUpdate))]
    private static class MainMenu
    {
        private static bool done;

        private static void Postfix()
        {
            if (done || LongEventHandler.AnyEventNowOrWaiting) return;
            if (check == null)
            {
                if (!StartLoading().IsCompleted) return;
                Load();
                // The reports of a mod that is switched off wait for its return.
                var groups = ReportMods.All.Where(mod => mod.Config.Server != null)
                    .Select(mod => (mod, entries.Where(entry => entry.Mod == mod.Id).ToList())).Where(group => group.Item2.Count > 0).ToList();
                if (groups.Count == 0) { done = true; return; }
                check = Task.Run(() => FetchAll(groups));
            }
            if (!check.IsCompleted) return;
            done = true;
            foreach (var (mod, entry, status) in check.Result)
            {
                if (ReplyWindow.HasNews(entry, status)) Find.WindowStack.Add(new ReplyWindow(mod, entry, status));
                // The author took a state back. The next one is news again.
                else if (status.State == "received") MarkRead(entry, status);
            }
        }
    }
}
