using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using HarmonyLib;
using RimWorld;
using UnityEngine;
using Verse;

namespace TellTheModder.Probe;

/// <summary>Runs with the mods that a player really has. Writes result.txt and mods.tsv with one line for each mod, and closes the game.</summary>
public sealed class ManyMods : GameComponent
{
    internal static readonly bool Active = GenCommandLine.CommandLineArgPassed("manymods");
    private readonly List<string> lines = [];
    private IEnumerator<int> steps;
    private int delay = 120;

    public ManyMods(Game game) { }

    private static string Folder => GenFilePaths.SaveDataFolderPath;

    public override void GameComponentUpdate()
    {
        if (!Active || delay < 0 || LongEventHandler.AnyEventNowOrWaiting || Find.CurrentMap == null || delay-- > 0) return;
        try
        {
            steps ??= Scenario().GetEnumerator();
            if (steps.MoveNext()) { delay = steps.Current; return; }
        }
        catch (Exception e) { lines.Add("FAIL " + e); }
        delay = -1;
        File.WriteAllLines(Path.Combine(Folder, "result.txt"), lines);
        Application.Quit();
    }

    private void Check(string name, bool ok, object detail = null) => lines.Add($"{(ok ? "ok  " : "FAIL")} {name} {detail}");
    private static void Shot(string name) => ScreenCapture.CaptureScreenshot(Path.Combine(Folder, name + ".png"));
    private static bool Ours(LogMessage message) => message.text.Contains(nameof(TellTheModder) + ".Report") || message.StackTrace?.Contains(nameof(TellTheModder) + ".Report") == true;

    private static double Time(Action action)
    {
        var watch = Stopwatch.StartNew();
        action();
        return watch.Elapsed.TotalMilliseconds;
    }

    private IEnumerable<int> Scenario()
    {
        Find.TickManager.Pause();
        var running = LoadedModManager.RunningModsListForReading.Where(mod => !mod.IsOfficialMod).ToList();
        var mods = ReportMods.All.ToList();
        lines.Add($"mods {running.Count}, in the list {mods.Count}, with GitHub {mods.Count(mod => mod.Config.Issues != null)}, with Steam {mods.Count(mod => mod.Discussions != null)}");
        lines.Add("not in the list: " + string.Join(", ", running.Where(mod => mods.All(other => other.Content != mod)).Select(mod => mod.Name)));

        // The game had to wait for nothing, because another thread was done long before.
        lines.Add($"waiting for the shared libraries {Time(() => _ = ReportMods.Shared.Count):0.0} ms");
        var database = TellTheModderMod.Database.Result;
        lines.Add($"reading the database in the other thread {Time(() => ModDatabase.Read(Path.Combine(LoadedModManager.GetMod<TellTheModderMod>().Content.RootDir, "Database"))):0.0} ms");
        var links = AccessTools.Method(typeof(ReportMods), "Unconnected");
        lines.Add($"links of all mods {Time(() => running.ForEach(mod => links.Invoke(null, [mod.ModMetaData, database]))):0.0} ms");
        // The first list with an error in the log reads the types of all mods.
        int found = 0;
        lines.Add($"namespaces of all mods {Time(() => found = mods.Sum(mod => mod.Namespaces.Length)):0.0} ms, {found} found");
        var twice = mods.SelectMany(mod => mod.Namespaces).GroupBy(name => name).Where(group => group.Count() > 1).Select(group => group.Key).ToList();
        Check("one owner", twice.Count == 0, string.Join(", ", twice) + "shared libraries: " + string.Join(", ", ReportMods.Shared));
        for (int i = 0; i < 100; i++) Log.Error($"Test {i}: {string.Join('.', "Nobody", "Knows", i)}");
        Farm.Fail();
        lines.Add($"errors of all mods {Time(() => found = mods.Sum(mod => mod.Errors().Count())):0.0} ms, {found} found, messages in the log {Log.Messages.Count()}");
        // The first thing of each mod that a player can select.
        var things = new Dictionary<ReportMod, Thing>();
        foreach (var mod in ReportMods.All)
            foreach (var def in DefDatabase<ThingDef>.AllDefsListForReading.Where(def => def.modContentPack == mod.Content && def.category is ThingCategory.Building or ThingCategory.Item && def.selectable && !def.IsCorpse && !def.IsBlueprint && !def.IsFrame))
            {
                try { things[mod] = ThingMaker.MakeThing(def, def.MadeFromStuff ? GenStuff.DefaultStuffFor(def) : null); break; }
                catch (Exception e) { lines.Add($"skipped {def.defName}: {e.GetType().Name}"); }
            }
        Check("owners", things.All(pair => ReportMods.Of(pair.Value) == pair.Key), $"things of {things.Count} mods");
        if (things.Count > 0)
        {
            var last = things.Values.Last();
            lines.Add($"one question of the panel {Time(() => { for (int i = 0; i < 100000; i++) ReportMods.Of(last)?.HasWarning(last); }) / 100:0.000} microseconds");
        }

        int wrong = 0;
        foreach (var (mod, thing) in things)
        {
            var place = Find.CurrentMap.Center;
            foreach (var old in place.GetThingList(Find.CurrentMap).Where(old => old is not Pawn).ToList()) old.Destroy();
            Thing placed = null;
            try { placed = GenSpawn.Spawn(thing, place, Find.CurrentMap); }
            catch (Exception e) { lines.Add($"not placed {thing.def.defName}: {e.GetType().Name}"); }
            if (placed is not { Spawned: true }) continue;
            AccessTools.PropertySetter(typeof(ReportButton), "Place").Invoke(null, [Rect.zero]);
            Find.Selector.ClearSelection();
            Find.Selector.Select(placed);
            yield return 6;
            bool selected = Find.Selector.SingleSelectedThing == placed;
            if (selected && ReportButton.Place.width <= 0) { wrong++; lines.Add($"no button at {placed.def.defName} of {mod.Name}"); }
            Shot("button-" + mod.Id);
            yield return 3;
            Find.Selector.ClearSelection();
            if (!placed.Destroyed) placed.Destroy();
        }
        Check("buttons", wrong == 0);

        double open = 0;
        foreach (var mod in ReportMods.All)
        {
            open = Math.Max(open, Time(() => ReportWindow.Open(mod)));
            yield return 4;
            var window = Find.WindowStack.Windows.FirstOrDefault(window => window is ReportWindow);
            if (window == null) Check("window", false, mod.Name);
            else window.Close(false);
            yield return 1;
        }
        lines.Add($"slowest window {open:0.0} ms");
        ReportPicker.Open();
        yield return 10;
        Shot("picker");
        yield return 5;
        Find.WindowStack.TryRemove(typeof(ReportPicker), false);
        Find.MainTabsRoot.SetCurrentTab(MainButtonDefOf.Menu);
        yield return 15;
        Shot("menu");
        yield return 5;

        var errors = Log.Messages.Where(message => message.type != LogMessageType.Message && Ours(message)).ToList();
        Check("log", errors.Count == 0, string.Join(" | ", errors.Select(message => message.text.Replace('\n', ' ')).Take(3)));
        File.WriteAllLines(Path.Combine(Folder, "mods.tsv"), ReportMods.All.Select(mod =>
            string.Join('\t', mod.Name, mod.Version, mod.Config.Issues, mod.Discussions, string.Join(", ", mod.Namespaces), mod.Errors().Count(), mod.Errors().FirstOrDefault()?.text.Split('\n')[0])));
    }
}
