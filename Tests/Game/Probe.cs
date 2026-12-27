using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Threading.Tasks;
using HarmonyLib;
using RimWorld;
using UnityEngine;
using Verse;

namespace ModReports.Probe;

/// <summary>What the author of a connected mod writes. These methods use nothing from Mod Reports.</summary>
public static class Farm
{
    internal static bool Problem;
    public static string Facts() => "Fields: 7";
    public static bool HasProblem(Thing thing) => Problem && thing.def.defName == "TestFarm_Machine";
    internal static void Fail()
    {
        try { throw new InvalidOperationException("The field is empty"); }
        catch (Exception e) { Log.Error("Test Farm: " + e); }
    }
}

/// <summary>Runs in a new test colony, writes result.txt with one line for each check, and closes the game.</summary>
public sealed class Probe : GameComponent
{
    private readonly List<string> lines = [];
    private IEnumerator<int> steps;
    private int delay = 60;

    public Probe(Game game) { }

    private static string Folder => GenFilePaths.SaveDataFolderPath;

    public override void GameComponentUpdate()
    {
        if (delay < 0 || LongEventHandler.AnyEventNowOrWaiting || Find.CurrentMap == null || delay-- > 0) return;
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
    private static Window Open(string name) => Find.WindowStack.Windows.FirstOrDefault(window => window.GetType().Name == name);
    private static T Field<T>(object of, string name) => (T)AccessTools.Field(of.GetType(), name).GetValue(of);

    private static Thing Place(string def, int x)
    {
        var place = Find.CurrentMap.Center + new IntVec3(x, 0, 0);
        foreach (var cell in GenAdj.OccupiedRect(place, Rot4.North, new IntVec2(3, 1)))
            foreach (var old in cell.GetThingList(Find.CurrentMap).Where(thing => thing is not Pawn).ToList()) old.Destroy();
        return GenSpawn.Spawn(ThingMaker.MakeThing(DefDatabase<ThingDef>.GetNamed(def)), place, Find.CurrentMap);
    }

    private IEnumerable<int> Scenario()
    {
        Find.TickManager.Pause();
        Check("mods", string.Join(", ", ReportMods.All.Select(mod => mod.Name)) == "Test Farm, Test Lamp", string.Join(", ", ReportMods.All.Select(mod => mod.Name)));
        Check("mistakes", Log.Messages.Count(m => m.text.StartsWith(ReportMods.Prefix) && m.text.Contains("Test Broken")) == 2);
        var (farm, lamp) = (ReportMods.All[0], ReportMods.All[1]);
        Check("namespaces", farm.Namespaces.SequenceEqual(["ModReports.Probe"]) && lamp.Namespaces.Length == 0, string.Join(", ", farm.Namespaces));
        Check("version", farm.Version == "2.3.4", farm.Version);
        Farm.Fail();
        Check("errors", farm.Errors().Count() == 1 && !lamp.Errors().Any());

        var machine = Place("TestFarm_Machine", 0);
        var block = Place("TestLamp_Block", 5);
        var wall = Place("Table2x2c", -5);
        Find.CameraDriver.JumpToCurrentMapLoc(machine.Position);
        foreach (var (thing, name) in new[] { (machine, "farm"), (block, "lamp"), (wall, "vanilla") })
        {
            AccessTools.PropertySetter(typeof(ReportButton), "Place").Invoke(null, [Rect.zero]);
            Farm.Problem = name == "farm";
            Find.Selector.ClearSelection();
            Find.Selector.Select(thing);
            yield return 10;
            Check("button-" + name, (ReportButton.Place.width > 0) == (name != "vanilla"), ReportButton.Place);
            Shot("button-" + name);
            yield return 5;
        }

        Find.MainTabsRoot.SetCurrentTab(MainButtonDefOf.Menu);
        yield return 15;
        Shot("menu");
        yield return 5;
        Find.MainTabsRoot.EscapeCurrentTab(false);
        ReportPicker.Open();
        yield return 10;
        Check("picker", Open("ReportPicker") != null);
        Shot("picker");
        yield return 5;
        Open("ReportPicker")?.Close(false);

        ReportWindow.Open(lamp);
        yield return 30;
        Shot("window-without-server");
        yield return 5;
        Open("ReportWindow").Close(false);
        yield return 5;

        Find.Selector.ClearSelection();
        Find.Selector.Select(machine);
        ReportWindow.Open(farm);
        yield return 20;
        var window = Open("ReportWindow");
        var accepted = Field<Task<bool>>(window, "accepted");
        for (int i = 0; i < 600 && !accepted.IsCompleted; i++) yield return 1;
        Check("server", accepted.IsCompletedSuccessfully && accepted.Result);
        AccessTools.Field(typeof(ReportWindow), "what").SetValue(window, "The machine stopped.");
        yield return 5;
        Shot("window");
        yield return 5;
        AccessTools.Method(typeof(ReportWindow), "Start").Invoke(window, [null]);
        for (int i = 0; i < 1200 && Field<object>(window, "state").ToString() == "Working"; i++) yield return 1;
        yield return 5;
        Check("sent", Field<object>(window, "state").ToString() == "Sent", Field<string>(window, "message").Replace('\n', ' '));
        Shot("sent");
        yield return 5;
        using (var zip = ZipFile.OpenRead(farm.Archive))
        {
            string Read(string name) => new StreamReader(zip.GetEntry(name).Open()).ReadToEnd();
            string text = Read("report.txt");
            Check("facts", text.Contains("Fields: 7") && text.Contains("Test Farm 2.3.4") && text.Contains("TestFarm_Machine"));
            Check("sections", !text.Contains("Could not read"), string.Join(", ", zip.Entries.Select(entry => $"{entry.FullName} {entry.Length}")));
            Check("names", !Read("Player.log").Contains(@"\Users\" + Environment.UserName, StringComparison.OrdinalIgnoreCase));
        }
        window.Close(false);
        yield return 5;

        // The local server answers at once. Then the check of the main menu runs here.
        using (var client = new System.Net.Http.HttpClient())
        {
            var hourly = client.GetAsync("http://127.0.0.1:8799/hourly");
            while (!hourly.IsCompleted) yield return 1;
        }
        var menu = AccessTools.Inner(typeof(ReportInbox), "MainMenu");
        AccessTools.Field(menu, "done").SetValue(null, false);
        AccessTools.Field(typeof(ReportInbox), "check").SetValue(null, null);
        for (int i = 0; i < 900 && !(bool)AccessTools.Field(menu, "done").GetValue(null); i++)
        {
            AccessTools.Method(menu, "Postfix").Invoke(null, null);
            yield return 1;
        }
        yield return 10;
        window = Open("ReplyWindow");
        Check("reply", window != null, window == null ? "" : Field<string>(window, "text").Replace('\n', ' '));
        Shot("reply");
        yield return 5;
    }
}
