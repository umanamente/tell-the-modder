using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using HarmonyLib;
using RimWorld;
using Steamworks;
using UnityEngine;
using Verse;
using Verse.Steam;

namespace TellTheModder;

/// <summary>
/// Everything a report contains. <see cref="Collect"/> reads the game on the main thread.
/// <see cref="Pack"/> reads and compresses files and may run on another thread.
/// </summary>
internal sealed class ReportData
{
    private const int MaxMachine = 40000;

    /// <summary>The mod that the report is about.</summary>
    internal ReportMod About { get; private init; }
    internal string What { get; private set; }
    internal string Contact { get; private set; }
    internal string Steam { get; private set; }
    internal string Mod { get; private set; }
    internal string Game { get; private set; }
    internal string System { get; private set; }
    internal string Language { get; private set; }
    internal string Selected { get; private set; }
    internal string FirstError { get; private set; }
    internal string Fingerprint { get; private set; }
    internal string Summary { get; private set; }
    /// <summary>Address of the uploaded files, or null.</summary>
    internal string Link { get; set; }
    /// <summary>Address of the save that the player gives to the author, or null.</summary>
    internal string SaveLink { get; set; }
    private byte[] picture;
    private readonly Dictionary<string, string> texts = [];
    private string log, settings, crashes;

    internal static FileInfo LastSave => GenFilePaths.AllSavedGameFiles.FirstOrDefault();

    internal string Facts => $"{About.Name} {Mod}, RimWorld {Game}, {System}, {LoadedModManager.RunningModsListForReading.Count} mods";

    private Secrets secrets;

    // Steam can be asked only on the main thread.
    private string steamName;

    private string Clean(string text) => Clean(text, secrets, steamName);
    private static string Clean(string text, Secrets secrets, string steamName) =>
        secrets.Clean(ReportText.Clean(text, Environment.UserName, Environment.MachineName, steamName));

    // A name of a setting stands as a text in the assembly of the mod. .NET stores it as UTF-16
    // after its length, so a part of a longer text does not count. Longer names than this are not used.
    private byte[][] code;
    private bool InCode(string name)
    {
        code ??= [.. About.Content.ModMetaData.RootDir.GetFiles("*.dll", SearchOption.AllDirectories).Select(file => File.ReadAllBytes(file.FullName))];
        if (name.Length > 63) return false;
        byte[] wanted = [(byte)(name.Length * 2 + 1), .. Encoding.Unicode.GetBytes(name)];
        return code.Any(bytes => bytes.AsSpan().IndexOf(wanted) >= 0);
    }

    /// <summary>Finds the keys in the settings of all mods. HugsLib keeps the settings of its mods in a file of its own.</summary>
    internal static Secrets FindSecrets(string settings)
    {
        string hugs = Path.Combine(settings, "..", "HugsLib", "ModSettings.xml");
        return Secrets.Read([.. Directory.Exists(settings) ? Directory.GetFiles(settings, "*.xml") : [], .. File.Exists(hugs) ? [hugs] : Array.Empty<string>()]);
    }

    internal static ReportData Collect(ReportMod mod, string what, string contact, bool withSteam, byte[] picture, Secrets secrets)
    {
        string steamName = SteamManager.Initialized ? SteamFriends.GetPersonaName() : null;
        var error = mod.Errors().FirstOrDefault();
        string errorText = error == null ? "" : Clean(error.text + "\n" + error.StackTrace, secrets, steamName);
        var selected = Current.ProgramState == ProgramState.Playing
            ? Find.Selector.SelectedObjects.OfType<Thing>().Where(b => b.Spawned).Take(3).ToList() : [];
        var data = new ReportData
        {
            About = mod,
            What = what.Trim(),
            Contact = contact.Trim(),
            Steam = withSteam ? $"{SteamFriends.GetPersonaName()} https://steamcommunity.com/profiles/{SteamUser.GetSteamID()}" : "",
            Mod = mod.Version,
            Game = VersionControl.CurrentVersionStringWithRev,
            System = SystemInfo.operatingSystem,
            Language = LanguageDatabase.activeLanguage?.folderName ?? "",
            Selected = string.Join(", ", selected.Select(b => $"{b.def.defName} {b.Position}")),
            FirstError = ReportText.Shorten(errorText, 4000, 1000),
            Fingerprint = ReportText.Fingerprint(errorText, mod.Namespaces),
            picture = picture,
            secrets = secrets,
            steamName = steamName,
            log = Application.consoleLogPath,
            crashes = Path.Combine(Application.persistentDataPath, "Crashes"),
            settings = GenFilePaths.ConfigFolderPath
        };
        var summary = new StringBuilder();
        data.Section(summary, "Game", data.GameFacts);
        data.Section(summary, "Errors", data.Errors);
        data.Section(summary, "Other mods that change the same methods", data.SharedPatches);
        foreach (var thing in selected) data.Section(summary, thing.def.defName, () => Describe(thing));
        data.texts["report.txt"] = $"{data.What}\n\n{data.Facts}\n\n{summary}";
        data.texts["mods.txt"] = Mods();
        data.Summary = ReportText.Shorten(summary.ToString(), 15000, 4000);
        return data;
    }

    // A report about a broken game must not fail because one part of the game is broken.
    private void Section(StringBuilder text, string title, Func<string> content)
    {
        string value;
        try { value = content(); }
        catch (Exception e) { value = "Could not read: " + e; }
        text.Append("== ").Append(title).Append(" ==\n").Append(Clean(value)).Append("\n\n");
    }

    private string GameFacts()
    {
        var text = new StringBuilder();
        text.Append("Expansions: ").AppendJoin(", ", ModsConfig.ActiveModsInLoadOrder.Where(m => m.Official && !m.IsCoreMod).Select(m => m.Name)).Append('\n');
        text.Append($"Graphics: {SystemInfo.graphicsDeviceName}, {Screen.width}x{Screen.height}, UI scale {Prefs.UIScale}\n");
        text.Append($"Developer mode: {Prefs.DevMode}\n\n{About.Name}: ").Append(About.Facts()).Append('\n');
        if (Current.ProgramState != ProgramState.Playing) return text.Append("No colony is loaded\n").ToString();
        text.Append($"Tick {Find.TickManager.TicksGame}, colony started in {Find.TickManager.gameStartAbsTick}\n");
        foreach (var map in Find.Maps)
            text.Append($"Map {map.uniqueID}: {map.Size.x}x{map.Size.z}, {map.Biome?.defName}, {map.mapPawns.FreeColonistsSpawnedCount} colonists, " +
                        $"{map.listerThings.AllThings.Count} things, {map.listerBuildings.allBuildingsColonist.Count} buildings\n");
        return text.ToString();
    }

    private string Errors()
    {
        var problems = Log.Messages.Where(m => m.type != LogMessageType.Message).ToList();
        var text = new StringBuilder($"{problems.Count} errors and warnings are still in the game's list\n");
        foreach (var message in problems.OrderByDescending(About.Owns).Take(25))
            text.Append($"[{message.type}, {message.repeats}x] {ReportText.Shorten(message.text, 1200, 300)}\n")
                .Append(message.type == LogMessageType.Error ? ReportText.Shorten(message.StackTrace, 1500, 0) + "\n" : "");
        return text.ToString();
    }

    // Two mods in one method are the usual cause of a conflict.
    private string SharedPatches()
    {
        var own = About.Assemblies;
        var lines = new List<string>();
        foreach (var method in Harmony.GetAllPatchedMethods())
        {
            if (Harmony.GetPatchInfo(method) is not { } info) continue;
            var patches = info.Prefixes.Concat(info.Postfixes).Concat(info.Transpilers).Concat(info.Finalizers)
                .ToLookup(patch => own.Contains(patch.PatchMethod.DeclaringType?.Assembly), patch => patch.owner);
            if (patches[true].Any() && patches[false].Any())
                lines.Add($"{method.DeclaringType?.FullName}.{method.Name}: {string.Join(", ", patches[false].Distinct())}");
        }
        return lines.Count == 0 ? "none" : string.Join("\n", lines.Order(StringComparer.Ordinal).Take(200));
    }

    private static string Describe(Thing thing)
    {
        var text = new StringBuilder($"{thing.LabelCap}, map {thing.Map.uniqueID}, {thing.Position}, rotation {thing.Rotation.AsInt}\n");
        if (thing.TryGetComp<CompPowerTrader>() is { } power)
            text.Append($"Power: {(power.PowerOn ? "on" : "off")}, {power.PowerOutput} W\n");
        text.Append(thing.GetInspectString()).Append("\n\nCells around it:\n");
        foreach (var cell in thing.OccupiedRect().ExpandedBy(1).ClipInsideMap(thing.Map))
        {
            var others = cell.GetThingList(thing.Map).Where(t => t != thing).Take(8).Select(t => $"{t.def.defName} x{t.stackCount}").ToList();
            if (others.Count > 0) text.Append(cell).Append(": ").AppendJoin(", ", others).Append('\n');
        }
        // The saved state of a full archive takes seconds to write and says nothing new.
        if ((thing as IThingHolder)?.GetDirectlyHeldThings()?.Count > 200) return text.ToString();
        return text.Append("\nSaved state:\n").Append(ReportText.Shorten(Scribe.saver.DebugOutputFor(thing), MaxMachine, 0)).ToString();
    }

    private static string Mods() => string.Join("\n", LoadedModManager.RunningModsListForReading.Select((mod, index) =>
        $"{index + 1}. {mod.Name} | {mod.PackageIdPlayerFacing} | {mod.ModMetaData?.ModVersion} | " +
        (mod.ModMetaData?.OnSteamWorkshop == true ? "Workshop " + mod.ModMetaData.GetPublishedFileId() : mod.ModMetaData?.Source.ToString())));

    /// <summary>Writes the zip file.</summary>
    internal void Pack()
    {
        Directory.CreateDirectory(About.Folder);
        AddLog();
        foreach (var file in Directory.Exists(settings) ? Directory.GetFiles(settings, $"Mod_{About.Content.FolderName}_*.xml") : [])
            texts["settings/" + Path.GetFileName(file)] = Clean(Secrets.Settings(ReadShared(file, 5_000_000, 0), InCode));
        AddCrash();
        if (SaveLink != null) texts["report.txt"] += $"\nSaved game: {SaveLink}\n";
        Write();
    }

    /// <summary>Writes a zip file with the save, which goes its own way. The caller deletes it.</summary>
    internal void PackSave(string save)
    {
        Directory.CreateDirectory(About.Folder);
        using var zip = new ZipArchive(File.Create(About.SaveArchive), ZipArchiveMode.Create);
        using var source = new FileStream(save, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        using var target = zip.CreateEntry("save.rws").Open();
        secrets.Copy(source, target);
    }

    private void AddLog()
    {
        if (File.Exists(log)) texts["Player.log"] = Clean(ReadShared(log, 1_000_000, 3_000_000));
    }

    // RimWorld 1.7 writes a zip for each crash. Its memory dump can contain anything, so only two texts are taken.
    // All copies of the game share this folder, and a crash of another copy says nothing about this one.
    private void AddCrash()
    {
        if (!Directory.Exists(crashes)) return;
        var recent = new DirectoryInfo(crashes).GetFiles("*.zip").Where(file => file.LastWriteTimeUtc > DateTime.UtcNow.AddDays(-2));
        foreach (var file in recent.OrderByDescending(file => file.LastWriteTimeUtc).Take(10))
        {
            try
            {
                using var zip = ZipFile.OpenRead(file.FullName);
                string Read(string name)
                {
                    if (zip.GetEntry(name) is not { } entry) return "";
                    using var reader = new StreamReader(entry.Open());
                    return Clean(ReportText.Shorten(reader.ReadToEnd(), 1_000_000, 1_000_000));
                }
                string written = Read("Player.log");
                if (!ReportText.SameGame(written, texts.GetValueOrDefault("Player.log"))) continue;
                double hours = (DateTime.UtcNow - file.LastWriteTimeUtc).TotalHours;
                texts["crash/summary.txt"] = FormattableString.Invariant($"The game crashed {hours:0.0} hours before this report.\n\n{Read("summary.txt")}");
                if (written.Length > 0) texts["crash/Player.log"] = written;
                return;
            }
            catch (Exception e) when (e is IOException or InvalidDataException) { texts["crash/error.txt"] = Clean(e.Message); }
        }
    }

    private void Write()
    {
        using var zip = new ZipArchive(File.Create(About.Archive), ZipArchiveMode.Create);
        foreach (var (name, text) in texts)
        {
            using var writer = new StreamWriter(zip.CreateEntry(name).Open());
            writer.Write(text);
        }
        if (picture == null) return;
        using var stream = zip.CreateEntry("screenshot.jpg", CompressionLevel.NoCompression).Open();
        stream.Write(picture);
    }

    // The game keeps its log open, and a log of a broken game can take gigabytes.
    private static string ReadShared(string path, int head, int tail)
    {
        using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        if (stream.Length <= head + tail)
        {
            using var reader = new StreamReader(stream);
            return reader.ReadToEnd();
        }
        var buffer = new byte[head + tail];
        stream.ReadExactly(buffer, 0, head);
        long skipped = stream.Length - head - tail;
        stream.Seek(-tail, SeekOrigin.End);
        stream.ReadExactly(buffer, head, tail);
        return Encoding.UTF8.GetString(buffer, 0, head) + $"\n\n... {skipped} bytes left out ...\n\n" + Encoding.UTF8.GetString(buffer, head, tail);
    }
}
