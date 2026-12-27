using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using HarmonyLib;
using UnityEngine;
using Verse;

namespace TellTheModder;

/// <summary>All running mods that a player can report a problem of.</summary>
[StaticConstructorOnStartup]
internal static class ReportMods
{
    internal const string Prefix = "[Tell the Modder] ";
    internal static List<ReportMod> All { get; } = [];
    internal static string Folder => Path.Combine(GenFilePaths.SaveDataFolderPath, "TellTheModder");

    /// <summary>Namespaces in more than one mod. They are copies of a library, so an error there does not show whose it is.</summary>
    internal static HashSet<string> Shared => shared ??= [.. All.SelectMany(mod => mod.Roots).GroupBy(name => name).Where(group => group.Count() > 1).Select(group => group.Key)];
    private static HashSet<string> shared;

    // The assemblies of all mods are loaded by now.
    static ReportMods()
    {
        var database = ReadDatabase();
        foreach (var content in LoadedModManager.RunningModsListForReading)
        {
            if (content.IsOfficialMod) continue;
            string file = Path.Combine(content.RootDir, "About", ReportConfig.FileName);
            var mistakes = new List<string>();
            // A mistake of one author must not take the reports of the other mods away.
            try
            {
                bool connected = File.Exists(file);
                var config = connected ? ReportConfig.Parse(File.ReadAllText(file), mistakes) : Unconnected(content.ModMetaData, database);
                if (config is null or { Off: true }) continue;
                var mod = new ReportMod(content, config, mistakes);
                // Without the file it is not the author's mistake that reports have nowhere to go.
                if (!connected) mistakes.Clear();
                if (mod.Config.Server != null || mod.Config.Issues != null || mod.Discussions != null) All.Add(mod);
            }
            catch (Exception e) { mistakes.Add(e.ToString()); }
            foreach (string mistake in mistakes) Log.Warning($"{Prefix}{content.Name}, About/{ReportConfig.FileName}: {mistake}");
        }
        All.SortBy(mod => mod.Name);
    }

    private static ReportConfig Unconnected(ModMetaData meta, ModDatabase database)
    {
        var (steam, package) = (ReportMod.SteamNumber(meta), meta.PackageIdNonUnique);
        return database.Find(steam, package) is { Reports: false } ? null : ReportConfig.Unconnected(database.Repository(steam, package, meta.Url));
    }

    private static ModDatabase ReadDatabase()
    {
        var database = new ModDatabase();
        string folder = Path.Combine(LoadedModManager.GetMod<TellTheModderMod>().Content.RootDir, "Database");
        foreach (string name in new[] { "Corrections.xml", "Found.xml" })
        {
            try { database.Add(File.ReadAllText(Path.Combine(folder, name))); }
            catch (Exception e) { Log.Warning($"{Prefix}{name} could not be read, so some mods have no link to GitHub. {e.Message}"); }
        }
        return database;
    }

    internal static ReportMod Of(Thing thing) => thing.def.modContentPack is { } content ? All.Find(mod => mod.Content == content) : null;
}

/// <summary>Starts the mod. Its settings page is one of the places where a player finds the reports.</summary>
public sealed class TellTheModderMod : Mod
{
    public TellTheModderMod(ModContentPack content) : base(content) => new Harmony("umanamente.tellthemodder").PatchAll(typeof(TellTheModderMod).Assembly);

    public override string SettingsCategory() => Content.Name;

    public override void DoSettingsWindowContents(Rect inRect) => ReportPicker.DrawList(inRect);
}
