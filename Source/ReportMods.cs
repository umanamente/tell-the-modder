using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using HarmonyLib;
using UnityEngine;
using Verse;

namespace ModReports;

/// <summary>All running mods that take reports.</summary>
[StaticConstructorOnStartup]
internal static class ReportMods
{
    internal const string Prefix = "[Mod Reports] ";
    internal static List<ReportMod> All { get; } = [];
    internal static string Folder => Path.Combine(GenFilePaths.SaveDataFolderPath, "ModReports");

    // The assemblies of all mods are loaded by now.
    static ReportMods()
    {
        foreach (var content in LoadedModManager.RunningModsListForReading)
        {
            string file = Path.Combine(content.RootDir, "About", ReportConfig.FileName);
            if (!File.Exists(file)) continue;
            var mistakes = new List<string>();
            // A mistake of one author must not take the reports of the other mods away.
            try
            {
                var mod = new ReportMod(content, ReportConfig.Parse(File.ReadAllText(file), mistakes), mistakes);
                if (mod.Config.Server != null || mod.Config.Issues != null || mod.Discussions != null) All.Add(mod);
            }
            catch (Exception e) { mistakes.Add(e.ToString()); }
            foreach (string mistake in mistakes) Log.Warning($"{Prefix}{content.Name}, About/{ReportConfig.FileName}: {mistake}");
        }
        All.SortBy(mod => mod.Name);
    }

    internal static ReportMod Of(Thing thing) => thing.def.modContentPack is { } content ? All.Find(mod => mod.Content == content) : null;
}

/// <summary>Starts the mod. Its settings page is one of the places where a player finds the reports.</summary>
public sealed class ModReportsMod : Mod
{
    public ModReportsMod(ModContentPack content) : base(content) => new Harmony("umanamente.modreports").PatchAll(typeof(ModReportsMod).Assembly);

    public override string SettingsCategory() => Content.Name;

    public override void DoSettingsWindowContents(Rect inRect) => ReportPicker.DrawList(inRect);
}
