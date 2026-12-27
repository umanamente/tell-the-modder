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

namespace TellTheModder.Probe;

/// <summary>What the author of a connected mod writes. These methods use nothing from Tell the Modder.</summary>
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
    // The second half runs after the game has loaded the cleaned save, in another component.
    private static readonly List<string> lines = [];
    private static Func<IEnumerable<int>> second;
    private IEnumerator<int> steps;
    private int delay = 60;
    private readonly bool after = second != null;

    public Probe(Game game) { }

    private static string Folder => GenFilePaths.SaveDataFolderPath;

    public override void GameComponentUpdate()
    {
        if (ManyMods.Active || delay < 0 || LongEventHandler.AnyEventNowOrWaiting || Find.CurrentMap == null || delay-- > 0) return;
        try
        {
            steps ??= (second ?? Scenario)().GetEnumerator();
            if (steps.MoveNext()) { delay = steps.Current; return; }
        }
        catch (Exception e) { lines.Add("FAIL " + e); }
        delay = -1;
        if (second != null && steps != null && !after) return;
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
        Check("mods", string.Join(", ", ReportMods.All.Select(mod => mod.Name)) == "Harmony, Test Farm, Test Lamp, Test Quiet", string.Join(", ", ReportMods.All.Select(mod => mod.Name)));
        Check("mistakes", Log.Messages.Count(m => m.text.StartsWith(ReportMods.Prefix) && m.text.Contains("Test Broken")) == 2);
        ReportMod Named(string name) => ReportMods.All.Find(mod => mod.Name == name);
        var (farm, lamp, quiet) = (Named("Test Farm"), Named("Test Lamp"), Named("Test Quiet"));
        Check("links", quiet.Config.Issues == "https://github.com/test-owner/quiet-mod/issues/new" && quiet.Discussions.EndsWith("/discussions/1234567890"), quiet.Config.Issues + " " + quiet.Discussions);
        Check("harmony", Named("Harmony").Config.Issues != null, Named("Harmony").Config.Issues);
        Check("namespaces", farm.Namespaces.SequenceEqual(["TellTheModder.Probe"]) && lamp.Namespaces.Length == 0, string.Join(", ", farm.Namespaces));
        Check("version", farm.Version == "2.3.4", farm.Version);
        Farm.Fail();
        Check("errors", farm.Errors().Count() == 1 && !lamp.Errors().Any());

        var machine = Place("TestFarm_Machine", 0);
        var block = Place("TestLamp_Block", 5);
        var stone = Place("TestQuiet_Block", 9);
        var wall = Place("Table2x2c", -5);
        Find.CameraDriver.JumpToCurrentMapLoc(machine.Position);
        foreach (var (thing, name) in new[] { (machine, "farm"), (block, "lamp"), (stone, "quiet"), (wall, "vanilla") })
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

        RepositoryState.Api = "http://127.0.0.1:8799/github";
        Check("site", lamp.Site == "forum.example.dev" && quiet.Site == null, lamp.Site);
        ReportWindow.Open(lamp);
        yield return 30;
        var hook = Open("ReportWindow");
        AccessTools.Field(typeof(ReportWindow), "what").SetValue(hook, "The lamp is dark.");
        yield return 5;
        Shot("window-webhook");
        yield return 5;
        // The pretended receiver fails first.
        foreach (string expected in new[] { "Failed", "Sent" })
        {
            AccessTools.Method(typeof(ReportWindow), "Start").Invoke(hook, [null]);
            for (int i = 0; i < 1200 && Field<object>(hook, "state").ToString() == "Working"; i++) yield return 1;
            yield return 5;
            Check("webhook-" + expected, Field<object>(hook, "state").ToString() == expected, Field<string>(hook, "message").Replace('\n', ' '));
            Shot("webhook-" + expected);
            yield return 5;
            if (expected == "Sent") continue;
            AccessTools.Field(typeof(ReportWindow), "state").SetValue(hook, Enum.ToObject(AccessTools.Inner(typeof(ReportWindow), "State"), 0));
            yield return 5;
            Shot("window-webhook-again");
            yield return 5;
        }
        hook.Close(false);
        yield return 5;

        // The report of a mod whose author did nothing, with the files on a pretended Google Drive.
        var opened = new List<string>();
        ReportUi.Browse = opened.Add;
        Storage.All = [new GoogleDrive("id", "", "https://google.invalid/auth", "http://127.0.0.1:8799/google/token", "http://127.0.0.1:8799/google"),
            new Dropbox("id"), new GitHubGist("id", "http://127.0.0.1:8799/github", "http://127.0.0.1:8799/github")];
        AccessTools.Field(typeof(ReportWindow), "storage").SetValue(null, null);
        ReportWindow.Open(quiet);
        yield return 30;
        var other = Open("ReportWindow");
        AccessTools.Field(typeof(ReportWindow), "what").SetValue(other, "The block is invisible.");
        AccessTools.Field(typeof(ReportWindow), "withUpload").SetValue(other, true);
        yield return 5;
        var state = Field<Task<RepositoryState>>(other, "repository");
        for (int i = 0; i < 600 && !state.IsCompleted; i++) yield return 1;
        string doubt = (string)AccessTools.Method(typeof(ReportWindow), "Doubt").Invoke(other, [state.Result]);
        Check("doubt", doubt.Contains(ReportUi.Tr("GitHubUnsure")) && doubt.Contains(ReportUi.Tr("GitHubAbandoned")) && doubt.Contains("2022-09-18") && doubt.Contains("58"), doubt);
        yield return 5;
        Shot("window-drive");
        yield return 5;
        AccessTools.Method(typeof(ReportWindow), "Start").Invoke(other, [AccessTools.MethodDelegate<Action<ReportData>>(AccessTools.Method(typeof(ReportWindow), "OpenGitHub"), other)]);
        for (int i = 0; i < 600 && opened.Count == 0; i++) yield return 1;
        yield return 10;
        Shot("drive-wait");
        yield return 5;
        var asked = opened[0].Split('?', '&').Select(part => part.Split('=')).Where(part => part.Length == 2).ToDictionary(part => part[0], part => Uri.UnescapeDataString(part[1]));
        using (var browser = new System.Net.Http.HttpClient())
        {
            var page = browser.GetStringAsync($"{asked["redirect_uri"]}/?state={asked["state"]}&code=1");
            while (!page.IsCompleted) yield return 1;
            Check("allowed", page.Result.Contains(System.Net.WebUtility.HtmlEncode(ReportUi.Tr("UploadDone"))));
        }
        for (int i = 0; i < 1200 && Field<object>(other, "state").ToString() == "Working"; i++) yield return 1;
        yield return 5;
        Check("drive", opened.Count == 2 && Uri.UnescapeDataString(opened[1]).Contains("https://drive.google.com/file/d/file/view"), Field<string>(other, "message").Replace('\n', ' '));
        Shot("drive-done");
        yield return 5;
        other.Close(false);
        yield return 5;

        // The same with GitHub, which takes only texts and wants a code.
        opened.Clear();
        AccessTools.Field(typeof(ReportWindow), "storage").SetValue(null, Storage.All[2]);
        ReportWindow.Open(quiet);
        yield return 30;
        other = Open("ReportWindow");
        AccessTools.Field(typeof(ReportWindow), "what").SetValue(other, "The block is invisible.");
        AccessTools.Field(typeof(ReportWindow), "withUpload").SetValue(other, true);
        yield return 5;
        Shot("window-github");
        yield return 5;
        AccessTools.Method(typeof(ReportWindow), "Start").Invoke(other, [AccessTools.MethodDelegate<Action<ReportData>>(AccessTools.Method(typeof(ReportWindow), "OpenGitHub"), other)]);
        for (int i = 0; i < 600 && opened.Count == 0; i++) yield return 1;
        yield return 10;
        Check("code", GUIUtility.systemCopyBuffer == "AB12-CD34", opened.FirstOrDefault());
        Shot("github-wait");
        for (int i = 0; i < 1800 && Field<object>(other, "state").ToString() == "Working"; i++) yield return 1;
        yield return 5;
        Check("gist", opened.Count == 2 && Uri.UnescapeDataString(opened[1]).Contains("https://gist.github.com/test"), Field<string>(other, "message").Replace('\n', ' '));
        other.Close(false);
        yield return 5;

        Find.Selector.ClearSelection();
        Find.Selector.Select(machine);
        // A mod that saves its key as plain text, and another one that writes this key into the log.
        const string key = "AbC9dEfGh1JkLmN0pQrStUv3";
        // The report shows only names that stand in the code of the mod. The room has a name that the player chose.
        string speed = "speed", apiKey = "apiKey", room = "Kitchen" + farm.Version.Length;
        File.WriteAllText(Path.Combine(GenFilePaths.ConfigFolderPath, $"Mod_{farm.Content.FolderName}_FarmMod.xml"),
            $"<SettingsBlock><ModSettings><{speed}>7</{speed}><{apiKey}>{key}</{apiKey}><owner>MyCat</owner><!-- MyCat --><{room}>1</{room}></ModSettings></SettingsBlock>");
        Log.Warning("Sent with " + key);
        // The player keeps the save alone, unless the second box is ticked. Private things are in the name of a colonist.
        var person = Find.CurrentMap.mapPawns.FreeColonistsSpawned[0];
        person.Name = new NameTriple("ann.b@example.org", key, "76561198000000001");
        int people = Find.CurrentMap.mapPawns.FreeColonistsSpawnedCount;
        GameDataSaveLoader.SaveGame("Probe");
        string Storages() => ReadShared(Path.Combine(Folder, "server.log"));
        int Shared() => Storages().Split("/drive/v3/files/file/permissions").Length - 1;
        int before = Shared();
        foreach (bool sends in new[] { false, true })
        {
            ReportWindow.Open(farm);
            yield return 20;
            var own = Open("ReportWindow");
            var ready = Field<Task<ReportServer.Health>>(own, "server");
            for (int i = 0; i < 600 && !ready.IsCompleted; i++) yield return 1;
            bool first = (bool)AccessTools.Field(typeof(ReportWindow), "keepSave").GetValue(null) && !Field<bool>(own, "sendSave");
            AccessTools.Field(typeof(ReportWindow), "what").SetValue(own, "The machine stopped.");
            AccessTools.Field(typeof(ReportWindow), "sendSave").SetValue(own, sends);
            yield return 5;
            Shot("window-save-" + (sends ? "send" : "keep"));
            yield return 5;
            AccessTools.Method(typeof(ReportWindow), "Start").Invoke(own, [null]);
            for (int i = 0; i < 1200 && Field<object>(own, "state").ToString() == "Working"; i++) yield return 1;
            var saving = Field<Task>(own, "saving");
            for (int i = 0; i < 1200 && saving is { IsCompleted: false }; i++) yield return 1;
            yield return 5;
            Shot("sent-save-" + (sends ? "send" : "keep"));
            yield return 5;
            using (var zip = ZipFile.OpenRead(farm.Archive))
            {
                bool link = new StreamReader(zip.GetEntry("report.txt").Open()).ReadToEnd().Contains("Saved game: https://drive.google.com/file/d/file/view");
                Check("save-" + (sends ? "send" : "keep"), first && Field<object>(own, "state").ToString() == "Sent" && link == sends && zip.GetEntry("save.rws") == null
                    && (sends ? saving == null : saving?.IsCompletedSuccessfully == true) && Shared() - before == (sends ? 1 : 0) && !File.Exists(farm.SaveArchive), saving?.Exception);
            }
            own.Close(false);
            yield return 5;
        }
        Check("save-link", Storages().Contains("### Saved game") && Storages().Contains("https://drive.google.com/file/d/file/view"));

        ReportWindow.Open(farm);
        yield return 20;
        var window = Open("ReportWindow");
        var server = Field<Task<ReportServer.Health>>(window, "server");
        for (int i = 0; i < 600 && !server.IsCompleted; i++) yield return 1;
        Check("server", server.IsCompletedSuccessfully && server.Result is { Accepts: true }, server.Result);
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
            string settings = Read($"settings/Mod_{farm.Content.FolderName}_FarmMod.xml");
            Check("secrets", settings.Contains("<speed>7<") && !settings.Contains("MyCat") && !settings.Contains("Kitchen") && settings.Contains("<apiKey>") && Read("Player.log").Contains("Sent with <hidden>")
                && zip.Entries.Where(entry => entry.Name.EndsWith(".txt") || entry.Name.EndsWith(".xml") || entry.Name.EndsWith(".log")).All(entry => !Read(entry.FullName).Contains(key)), settings.Replace('\n', ' ').Replace("\r", ""));
            Check("names", !Read("Player.log").Contains(@"\Users\" + Environment.UserName, StringComparison.OrdinalIgnoreCase));
        }
        window.Close(false);
        yield return 5;

        ReportStatus Status(string state)
        {
            string name = Convert.ToHexStringLower(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes("name:k")))[..32];
            return ReportStatus.Find(System.Text.Json.JsonDocument.Parse($$$"""{"issues":[{"issue":1,"state":"{{{state}}}"}],"reports":{"{{{name}}}":{"issue":1}} }""").RootElement, "k");
        }
        var known = new ReportInbox.Entry { State = "question" };
        Check("unknown state", ReplyWindow.HasNews(known, Status("accepted")) && !ReplyWindow.HasNews(known, Status("received")) && !ReplyWindow.HasNews(known, Status("someday")));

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
        window?.Close(false);

        // The game must load what the author gets.
        string saves = Path.GetDirectoryName(GenFilePaths.FilePathForSavedGame("Probe"));
        using (var from = File.OpenRead(GenFilePaths.FilePathForSavedGame("Probe")))
        using (var to = File.Create(Path.Combine(saves, "Clean.rws")))
            ReportData.FindSecrets(GenFilePaths.ConfigFolderPath).Copy(from, to);
        string text2 = File.ReadAllText(Path.Combine(saves, "Clean.rws"));
        Check("clean save", !text2.Contains(key) && !text2.Contains("ann.b") && !text2.Contains("76561198000000001"), text2.Length);
        int errors = Log.Messages.Count(m => m.type == LogMessageType.Error);
        second = () => Loaded(people, errors);
        GameDataSaveLoader.LoadGame("Clean");
    }

    private IEnumerable<int> Loaded(int people, int errors)
    {
        yield return 30;
        var names = Find.CurrentMap.mapPawns.FreeColonistsSpawned.Select(person => person.Name.ToStringFull).ToList();
        var news = Log.Messages.Where(m => m.type == LogMessageType.Error).Skip(errors).Select(m => m.text).ToList();
        Check("loaded", names.Count == people && names.Any(name => name.Contains("hidden")) && news.Count == 0, string.Join(", ", names) + " " + string.Join(" | ", news));
        Shot("loaded");
        yield return 5;
    }

    private static string ReadShared(string path)
    {
        using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
        using var reader = new StreamReader(stream);
        return reader.ReadToEnd();
    }
}
