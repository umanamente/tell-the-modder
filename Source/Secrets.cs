using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Xml;
using System.Xml.Linq;

namespace TellTheModder;

/// <summary>
/// Keeps keys and passwords out of a report. Mods save them as plain text in their settings, and some mods write them into the log.
/// It needs no game, so the unit tests can run it.
/// </summary>
internal sealed class Secrets
{
    internal const string Hidden = "<hidden>";
    internal static readonly Secrets None = new([]);

    private const RegexOptions Options = RegexOptions.CultureInvariant | RegexOptions.Compiled, AnyCase = Options | RegexOptions.IgnoreCase;
    private const string Number = @"[+-]?\d{1,9}(?:\.\d{1,17})?(?:E[+-]?\d{1,3})?";
    // One value, a range like 0.5~2, or a color and a position like (1, 0.5, 0, 1). A long row of digits can be a secret.
    private static readonly Regex Plain = new($@"^\s*(?:true|false|\(?{Number}(?:(?:~|,\s*){Number})*\)?)?\s*$", AnyCase);
    // Not only "key": many mods save the keys of the keyboard.
    private static readonly Regex SecretName = new(@"(?:api|access|secret|private|auth|licen[cs]e)[_-]?key|token|passw|secret|credential|bearer", AnyCase);
    private static readonly Regex Random = new(@"^(?=.*[A-Za-z])(?=(?:\D*\d+){2})[\w+/=.:~-]{20,}$", Options);
    // The second net, for keys that are in no settings file. "PublicKeyToken" is a part of the names of assemblies.
    private static readonly Regex Named = new(
        @"((?<!\w)(?!PublicKeyToken)\w{0,40}(?:api[_-]?key|access[_-]?key|secret|token|passwo?r?d)[""']?\s*[:=]\s*[""']?|(?:[?&]|&amp;)key=|\bBearer\s+)[^\s""'<>&,;]{8,}", AnyCase);
    private static readonly Regex Known = new(@"\b(?:sk-[\w-]{16,}|gh[oprsu]_\w{20,}|github_pat_\w{20,}|AIza[\w-]{30,}|xox[a-z]-[\w-]{10,}|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]+)", Options);

    // A name and a password in an address, an address of a computer, an e-mail address and the number of a Steam account.
    // Four numbers with dots alone are usually a version.
    private static readonly Regex Login = new(@"(?<=://)[^\s/@""'<>]+@", Options);
    private static readonly Regex Computer = new(@"(?<=://)\d{1,3}(?:\.\d{1,3}){3}|(?<![\w.])\d{1,3}(?:\.\d{1,3}){3}(?=:\d)", Options);
    private static readonly Regex Person = new(@"(?<![\w.+-])[\w.+-]{1,64}@[\w-]+(?:\.[\w-]+)*\.[A-Za-z]{2,}|(?<!\d)7656119\d{10}(?!\d)", Options);

    private readonly string[] values;

    // The longest first, because one secret can be a part of another. A save has them as XML writes them.
    private Secrets(IReadOnlyCollection<string> found) => values = [.. found.Concat(found.Select(value => new XText(value).ToString())).Distinct().OrderByDescending(value => value.Length)];

    /// <summary>Reads settings files of all mods, because any of them can write its key into the common log.</summary>
    internal static Secrets Read(IEnumerable<string> files)
    {
        var found = new List<string>();
        foreach (string file in files)
        {
            try
            {
                using var stream = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
                found.AddRange(In(XDocument.Load(stream)));
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException or XmlException) { }
        }
        return new Secrets(found);
    }

    internal static Secrets Parse(string xml) => new([.. In(XDocument.Parse(xml))]);

    private static IEnumerable<string> In(XDocument settings) =>
        from text in settings.DescendantNodes().OfType<XText>()
        let value = text.Value.Trim()
        where value.Length >= 6 && !Plain.IsMatch(value)
        where Random.IsMatch(value) || text.Ancestors().Any(line => SecretName.IsMatch(line.Name.LocalName))
        select value;

    /// <summary>Removes the secrets of this player and everything that looks like a key.</summary>
    internal string Clean(string text)
    {
        if (string.IsNullOrEmpty(text)) return "";
        return Remove(text, Hidden);
    }

    private string Remove(string text, string mark)
    {
        text = values.Aggregate(text, (current, value) => current.Replace(value, mark, StringComparison.Ordinal));
        text = Known.Replace(Named.Replace(text, "$1" + mark), mark);
        text = Computer.Replace(Login.Replace(text, mark + "@"), mark);
        // The game expects a number where a number was.
        return Person.Replace(text, found => found.Value.Contains('@') || mark == Hidden ? mark : new string('0', found.Length));
    }

    // In a save "<hidden>" would become a tag. Most lines are numbers and names of the game, and a save has millions of them.
    private string CleanLine(string line)
    {
        bool suspicious = line.AsSpan().IndexOfAny(Marks) >= 0 || line.Contains(':') && line.Contains('.') || values.Any(value => line.Contains(value, StringComparison.Ordinal));
        return suspicious ? ReportText.CleanFolders(Remove(line, "hidden"), "hidden") : line;
    }

    // Every pattern above needs one of these, or a colon and a dot.
    private static readonly System.Buffers.SearchValues<string> Marks = System.Buffers.SearchValues.Create(["@", "7656119", "://", ":\\", "\\", "/home/", "/Users/", "key", "token",
        "secret", "passw", "bearer", "sk-", "github_pat_", "gho_", "ghp_", "ghu_", "ghs_", "ghr_", "AIza", "xox", "eyJ"], StringComparison.OrdinalIgnoreCase);

    /// <summary>
    /// The settings of a mod with switches and numbers, but without anything else. A list of secret names would never be complete,
    /// so this one builds a new text only from what is harmless. Comments, attributes and unknown parts never get into it.
    /// </summary>
    /// <param name="inCode">Whether the mod itself contains this name. Another name can come from the player.</param>
    internal static string Settings(string xml, Func<string, bool> inCode)
    {
        try { return Harmless(XDocument.Parse(xml).Root, false, inCode).ToString(); }
        catch (XmlException) { return "The settings could not be read, so they were left out."; }
    }

    private static XElement Harmless(XElement line, bool secret, Func<string, bool> inCode)
    {
        string name = line.Name.LocalName;
        secret |= SecretName.IsMatch(name);
        var copy = new XElement(GameNames.Contains(name) || inCode(name) ? name : "hidden");
        if (line.HasElements) copy.Add(line.Elements().Select(inner => Harmless(inner, secret, inCode)));
        string value = string.Concat(line.Nodes().OfType<XText>().Select(text => text.Value));
        // A number in a field for passwords is a password.
        if (value.Trim().Length > 0) copy.Add(Plain.IsMatch(value) && (!secret || !value.Any(char.IsDigit)) ? value.Trim() : Mark(value));
        return copy;
    }

    // The game writes these names itself.
    private static readonly string[] GameNames = ["SettingsBlock", "ModSettings", "li", "keys", "values"];

    // The author still sees that a field is filled in.
    private static string Mark(string value) => $"[hidden, {value.Trim().Length} characters]";

    /// <summary>Copies a save without the secrets.</summary>
    internal void Copy(Stream save, Stream target)
    {
        int first = save.ReadByte();
        save.Position = 0;
        // Only a text can be read line by line. It starts with "<" or with the mark of UTF-8.
        if (first is not ('<' or 0xEF))
        {
            save.CopyTo(target);
            return;
        }
        using var reader = new StreamReader(save, Encoding.UTF8);
        using var writer = new StreamWriter(target, new UTF8Encoding(true));
        while (reader.ReadLine() is { } line) writer.WriteLine(CleanLine(line));
    }
}
