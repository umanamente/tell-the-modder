using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using System.Xml;
using System.Xml.Linq;

namespace TellTheModder;

/// <summary>
/// The file About/TellTheModder.xml of a mod that takes reports. It needs no game, so the unit tests can run it.
/// A mod without this file is never touched. Docs/Connect.md describes the file for authors.
/// </summary>
internal sealed class ReportConfig
{
    internal const string FileName = "TellTheModder.xml";

    /// <summary>Whether the author wants no reports from this mod.</summary>
    internal bool Off { get; private set; }
    /// <summary>Address of the report server, or null. Then the player sends the report on GitHub or Steam.</summary>
    internal string Server { get; private set; }
    /// <summary>Address that takes a report as one request, or null. It gives no answers, so a server goes first.</summary>
    internal string Webhook { get; private set; }
    /// <summary>Where the button "Send report" sends to, or null.</summary>
    internal string Direct => Server ?? Webhook;
    /// <summary>Public copy of the file with the states of all reports, or null.</summary>
    internal string Statuses { get; private set; }
    /// <summary>Address of a new issue on GitHub, or null.</summary>
    internal string Issues { get; private set; }
    /// <summary>Address of the discussions, or null. A Workshop mod has them without this line.</summary>
    internal string Discussions { get; private set; }
    /// <summary>Namespaces of the mod. Empty means that they are read from its assemblies.</summary>
    internal string[] Namespaces { get; private set; } = [];
    /// <summary>Static method "Type:Method" that returns more facts for the report, or null.</summary>
    internal string Facts { get; private set; }
    /// <summary>Static method "Type:Method" that tells whether a thing has a problem now, or null.</summary>
    internal string Warns { get; private set; }

    /// <summary>Repository "owner/name" that the author did not name in the file, or null. Its page may be wrong or abandoned.</summary>
    internal string Guessed { get; private set; }
    /// <summary>Whether the guessed repository surely belongs to the author.</summary>
    internal bool Sure { get; private set; }

    /// <summary>For a mod without the file. The repository is "owner/name" or null.</summary>
    internal static ReportConfig Unconnected(string repository, bool sure) =>
        new() { Issues = repository == null ? null : NewIssue("https://github.com/" + repository), Guessed = repository, Sure = sure };

    /// <summary>Reads the file. Mistakes are returned as texts for the author, and the wrong line is ignored.</summary>
    internal static ReportConfig Parse(string xml, List<string> mistakes)
    {
        var config = new ReportConfig();
        XElement root;
        try { root = XDocument.Parse(xml).Root; }
        catch (XmlException e)
        {
            mistakes.Add(e.Message);
            return config;
        }
        foreach (var line in root.Elements())
        {
            string name = line.Name.LocalName, value = line.Value.Trim();
            string Take(string result, string rule)
            {
                if (result == null) mistakes.Add($"<{name}> {rule}: {value}");
                return result;
            }
            switch (name)
            {
                case "server": config.Server = Take(ReportText.ServerAddress(value), "must be an https address"); break;
                case "webhook": config.Webhook = Take(ReportText.IsSafe(value, out var uri) ? uri.AbsoluteUri : null, "must be an https address"); break;
                case "statuses": config.Statuses = Take(Https(value), "must be an https address"); break;
                case "github": config.Issues = Take(NewIssue(value), "must look like https://github.com/owner/repository"); break;
                case "discussions": config.Discussions = Take(Https(value), "must be an https address"); break;
                case "off": config.Off = true; break;
                case "facts": config.Facts = Take(Method(value), "must look like Namespace.Type:Method"); break;
                case "warns": config.Warns = Take(Method(value), "must look like Namespace.Type:Method"); break;
                case "namespaces": config.Namespaces = [.. line.Elements("li").Select(li => li.Value.Trim()).Where(li => li.Length > 0)]; break;
                default: mistakes.Add($"<{name}> is unknown"); break;
            }
        }
        if (config.Server != null && config.Webhook != null)
        {
            mistakes.Add("<webhook> is not used beside <server>. The server can pass reports on to it");
            config.Webhook = null;
        }
        return config;
    }

    private static string Https(string value) =>
        Uri.TryCreate(value, UriKind.Absolute, out var uri) && uri.Scheme == Uri.UriSchemeHttps ? uri.AbsoluteUri : null;

    private static string NewIssue(string value)
    {
        var match = Regex.Match(value, @"^https://github\.com/([\w-]+/[\w.-]+?)(?:\.git)?/?$", RegexOptions.CultureInvariant);
        return match.Success ? $"https://github.com/{match.Groups[1].Value}/issues/new" : null;
    }

    private static string Method(string value) => Regex.IsMatch(value, @"^[\w.+]+:\w+$", RegexOptions.CultureInvariant) ? value : null;
}
