using System;
using System.Collections.Generic;
using System.IO;
using System.Text.RegularExpressions;
using System.Xml.Linq;

namespace TellTheModder;

/// <summary>
/// Repositories of mods whose authors did not connect their mod. It needs no game, so the unit tests can run it.
/// The Steam page of a mod is not here, because the game knows it.
/// </summary>
internal sealed class ModDatabase
{
    internal sealed record Entry(string Steam, string Package, string GitHub, bool Issues, bool Reports, bool Sure);

    private readonly Dictionary<string, Entry> bySteam = [], byPackage = new(StringComparer.OrdinalIgnoreCase);
    private readonly HashSet<string> repositories = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>What could not be read.</summary>
    internal List<string> Mistakes { get; } = [];

    /// <summary>Reads the files of the mod. It uses nothing from the game, so any thread can do it.</summary>
    internal static ModDatabase Read(string folder)
    {
        var database = new ModDatabase();
        foreach (string name in new[] { "Corrections.xml", "Found.xml" })
        {
            try { database.Add(File.ReadAllText(Path.Combine(folder, name))); }
            catch (Exception e) { database.Mistakes.Add($"{name} could not be read ({e.Message})"); }
        }
        return database;
    }

    /// <summary>Adds a file. Lines that were added before win.</summary>
    internal void Add(string xml)
    {
        foreach (var line in XDocument.Parse(xml).Root.Elements("mod"))
        {
            string Read(string name) => line.Attribute(name)?.Value.Trim() ?? "";
            var entry = new Entry(Read("steam"), Read("package"), Read("github"), Read("issues") != "closed", Read("reports") != "no", Read("sure") != "no");
            if (entry.Steam.Length > 0) bySteam.TryAdd(entry.Steam, entry);
            if (entry.Package.Length > 0) byPackage.TryAdd(entry.Package, entry);
            if (entry.GitHub.Length > 0) repositories.Add(entry.GitHub);
        }
    }

    /// <summary>The line of a mod, or null. The Workshop number is exact, while a copy often keeps the package id of the original.</summary>
    internal Entry Find(string steam, string package) =>
        steam.Length > 0 ? bySteam.GetValueOrDefault(steam) : byPackage.GetValueOrDefault(package);

    /// <summary>Repository "owner/name" of a mod, or null, and whether it surely belongs to the author.</summary>
    internal (string Name, bool Sure) Repository(string steam, string package, string url)
    {
        if (Find(steam, package) is { } entry) return entry.GitHub.Length > 0 && entry.Issues ? (entry.GitHub, entry.Sure) : default;
        // The page of a continued mod often names the repository of the first author, who must not get its reports.
        var match = Regex.Match(url ?? "", @"^https?://(?:www\.)?github\.com/([\w-]+/[\w.-]+?)(?:\.git)?(?:[/?#].*)?$", RegexOptions.CultureInvariant | RegexOptions.IgnoreCase);
        return match.Success && !repositories.Contains(match.Groups[1].Value) ? (match.Groups[1].Value, false) : default;
    }
}
