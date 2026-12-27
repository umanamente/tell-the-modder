using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using Steamworks;
using Verse;

namespace TellTheModder;

/// <summary>
/// A mod that a player can report a problem of. Everything the author did not write in the file comes from the mod itself.
/// For a mod without the file the links come from <see cref="ModDatabase"/> and from the game.
/// </summary>
internal sealed class ReportMod
{
    private readonly Func<string> facts;
    private Func<Thing, bool> warns;
    private string[] namespaces;
    // Another thread asks first, see ReportMods.
    private readonly Lazy<string[]> roots;

    internal ModContentPack Content { get; }
    internal ReportConfig Config { get; }
    internal string Id => Content.PackageIdPlayerFacing;
    internal string Name => Content.Name;
    internal string Version { get; }
    /// <summary>Names of the namespaces. An error with one of them belongs to this mod.</summary>
    internal string[] Namespaces => namespaces ??= Config.Namespaces.Length > 0 ? Config.Namespaces : [.. Roots.Except(ReportMods.Shared)];
    /// <summary>All namespaces in the assemblies, also those of libraries that other mods bring too.</summary>
    internal string[] Roots => roots.Value;
    internal string Discussions { get; }
    /// <summary>Name of the site if the discussions are not on Steam, or null.</summary>
    internal string Site { get; }
    internal List<Assembly> Assemblies => Content.assemblies.loadedAssemblies;
    /// <summary>Folder for the files of a report, inside the save data of the game.</summary>
    internal string Folder => Path.Combine(ReportMods.Folder, Id);
    internal string Archive => Path.Combine(Folder, Id + "-report.zip");
    internal string SaveArchive => Path.Combine(Folder, Id + "-save.zip");

    internal ReportMod(ModContentPack content, ReportConfig config, List<string> mistakes)
    {
        Content = content;
        Config = config;
        var assemblies = Assemblies.ToArray();
        roots = new(() => ReportText.Roots(assemblies.SelectMany(Types).Select(type => type.Namespace)));
        var meta = content.ModMetaData;
        Version = !meta.ModVersion.NullOrEmpty() ? meta.ModVersion : Assemblies.FirstOrDefault()?.GetName().Version?.ToString() ?? "";
        Discussions = config.Discussions ?? (SteamNumber(meta) is { Length: > 0 } number ? "https://steamcommunity.com/sharedfiles/filedetails/discussions/" + number : null);
        Site = Discussions != null && new Uri(Discussions).Host is var host && host != "steamcommunity.com" ? host : null;
        facts = Bind<Func<string>>(config.Facts, mistakes);
        warns = Bind<Func<Thing, bool>>(config.Warns, mistakes);
        if (config.Direct == null && config.Issues == null && Discussions == null)
            mistakes.Add("Reports have nowhere to go. Add <server>, <webhook>, <github> or <discussions>");
    }

    /// <summary>Number of the Workshop page, or an empty text. A local copy of a mod keeps it.</summary>
    internal static string SteamNumber(ModMetaData meta) => meta.GetPublishedFileId() is var id && id != PublishedFileId_t.Invalid && id.m_PublishedFileId > 0 ? id.ToString() : "";

    // A missing optional dependency makes some types of a mod unreadable.
    private static IEnumerable<Type> Types(Assembly assembly)
    {
        try { return assembly.GetTypes(); }
        catch (ReflectionTypeLoadException e) { return e.Types.Where(type => type != null); }
    }

    private T Bind<T>(string name, List<string> mistakes) where T : Delegate
    {
        if (name == null) return null;
        string[] parts = name.Split(':');
        var type = Assemblies.Select(assembly => assembly.GetType(parts[0])).FirstOrDefault(found => found != null);
        var result = type == null ? null : (T)Delegate.CreateDelegate(typeof(T), type, parts[1], false, false);
        if (result == null) mistakes.Add($"The mod has no static method {name} with the right parameters");
        return result;
    }

    internal string Facts() => facts?.Invoke() ?? "";

    /// <summary>Whether a thing shows a problem now. The panel asks in every frame, so a broken method is asked only once.</summary>
    internal bool HasWarning(Thing thing)
    {
        try { return warns != null && warns(thing); }
        catch (Exception e)
        {
            warns = null;
            Log.Warning($"{ReportMods.Prefix}{Config.Warns} of {Name} failed and is not used again. {e}");
            return false;
        }
    }

    internal bool Owns(LogMessage message) => ReportText.Mentions(message.text, Namespaces) || ReportText.Mentions(message.StackTrace, Namespaces);

    internal IEnumerable<LogMessage> Errors() => Log.Messages.Where(message => message.type == LogMessageType.Error && Owns(message));
}
