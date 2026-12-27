using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace TellTheModder;

/// <summary>Text of a problem report. It needs no game, so the unit tests can run it.</summary>
internal static class ReportText
{
    // Windows refuses to open much longer addresses.
    internal const int MaxAddress = 1900;

    /// <summary>Removes the names of the player's account and computer.</summary>
    internal static string Clean(string text, string user, string machine)
    {
        if (string.IsNullOrEmpty(text)) return "";
        // The folder of the account also covers a name that is too short or too common to replace everywhere.
        text = Regex.Replace(text, @"((?:[A-Za-z]:|/mnt/[a-z])?[\\/]+(?:Users|home)[\\/]+)[^\\/\r\n:""'<>|]+", "$1<user>",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
        text = Replace(text, user, "<user>");
        return Replace(text, machine, "<computer>");
    }

    private static string Replace(string text, string name, string mark) => name is not { Length: >= 4 } ? text
        : Regex.Replace(text, $@"(?<![\p{{L}}\p{{N}}_]){Regex.Escape(name)}(?![\p{{L}}\p{{N}}_])", mark,
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    internal static bool Mentions(string text, string[] namespaces) => text != null && namespaces.Any(name =>
    {
        // "Farm" must not match "BigFarm.Field" or the word "Farming".
        for (int at = text.IndexOf(name, StringComparison.Ordinal); at >= 0; at = text.IndexOf(name, at + 1, StringComparison.Ordinal))
        {
            int end = at + name.Length;
            if ((at == 0 || !char.IsLetterOrDigit(text[at - 1]) && text[at - 1] is not ('_' or '.')) && end < text.Length && text[end] is '.' or ':') return true;
        }
        return false;
    });

    // Compilers and bundled libraries put these into the assembly of a mod.
    private static readonly string[] Foreign = ["System", "Microsoft", "Verse", "RimWorld", "Unity", "UnityEngine", "HarmonyLib", "Newtonsoft", "JetBrains",
        "Mono", "MonoMod", "Multiplayer.API"];

    /// <summary>The shortest namespaces that cover all given ones, without those of the game and of common libraries.</summary>
    internal static string[] Roots(IEnumerable<string> namespaces)
    {
        var own = namespaces.Where(name => !string.IsNullOrEmpty(name) && !Foreign.Any(root => name == root || name.StartsWith(root + ".", StringComparison.Ordinal))).Distinct().ToList();
        return [.. own.Where(name => !own.Any(other => name.StartsWith(other + ".", StringComparison.Ordinal))).Order(StringComparer.Ordinal)];
    }

    /// <summary>Equal errors of different players get the same short code. Positions, names and numbers do not matter.</summary>
    internal static string Fingerprint(string error, string[] namespaces)
    {
        if (string.IsNullOrEmpty(error)) return "";
        // Without namespaces the pattern would match everything.
        if (namespaces.Length == 0) namespaces = ["?"];
        var type = Regex.Match(error, @"\b[\w.]*(?:Exception|Error)\b", RegexOptions.CultureInvariant).Value;
        var frames = Regex.Matches(error, $@"\b(?:{string.Join("|", namespaces.Select(Regex.Escape))})(?:\.[\w`+<>]+)+", RegexOptions.CultureInvariant)
            .Select(match => match.Value).Distinct().Take(3).ToList();
        if (type.Length == 0 && frames.Count == 0) return "";
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(type + "\n" + string.Join("\n", frames)));
        return Convert.ToHexStringLower(hash.AsSpan(0, 8));
    }

    /// <summary>Keeps the start and the end. The first errors and the last events are the useful parts of a log.</summary>
    internal static string Shorten(string text, int head, int tail) => text.Length <= head + tail ? text
        : string.Concat(text.AsSpan(0, head), $"\n\n... {text.Length - head - tail} characters left out ...\n\n", text.AsSpan(text.Length - tail));

    /// <summary>Address of a new GitHub issue with the text already filled in.</summary>
    internal static string IssueAddress(string issues, string archive, string what, string facts, string error, string link = null)
    {
        string start = $"{issues}?title={Uri.EscapeDataString(Title(what))}&body=";
        var body = new StringBuilder("### What happened\n\n").Append(what).Append("\n\n### Game\n\n").Append(facts);
        if (error.Length > 0) body.Append("\n\n### First error\n\n```\n").Append(error).Append("\n```");
        string files = $"\n\n### Files\n\n{link ?? $"Drag the file {archive} here."}\n";
        string end = Uri.EscapeDataString(files);

        // Letters outside English take up to nine characters each, so the limit applies to the finished address.
        var fitted = new StringBuilder(start);
        foreach (var rune in body.ToString().EnumerateRunes())
        {
            string part = Uri.EscapeDataString(rune.ToString());
            if (fitted.Length + part.Length + end.Length > MaxAddress) break;
            fitted.Append(part);
        }
        return fitted.Append(end).ToString();
    }

    /// <summary>Text for a discussion, which takes no files. Only Steam knows the code marks.</summary>
    internal static string Discussion(string what, string facts, string error, string link = null, bool steam = true) =>
        Shorten(what, 3000, 0) + "\n\n" + facts + (link == null ? "" : "\n\nLog and other files: " + link) + (error.Length > 0 ? (steam ? "\n\n[code]" : "\n\n") + Shorten(error, 3000, 0) + (steam ? "[/code]" : "") : "");

    /// <summary>Address of the server without a slash at the end, or null if reports would not be encrypted.</summary>
    internal static string ServerAddress(string address) =>
        IsSafe(address, out var uri) ? uri.GetLeftPart(UriPartial.Path).TrimEnd('/') : null;

    /// <summary>Whether a report would be encrypted on its way. A test on this computer needs no encryption.</summary>
    internal static bool IsSafe(string address, out Uri uri) =>
        Uri.TryCreate(address, UriKind.Absolute, out uri) && (uri.Scheme == Uri.UriSchemeHttps || uri.IsLoopback && uri.Scheme == Uri.UriSchemeHttp);

    /// <summary>The first line of the report.</summary>
    internal static string Title(string text)
    {
        string title = text.Split('\n')[0].Trim();
        return title.Length > 80 ? title[..80] : title;
    }
}
