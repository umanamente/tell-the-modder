using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Runtime.CompilerServices;
using System.Text.RegularExpressions;
using System.Xml.Linq;
using Xunit;

namespace TellTheModder.Tests;

public sealed class ReportConfigTests
{
    private static ReportConfig Parse(string lines, out List<string> mistakes)
    {
        mistakes = [];
        return ReportConfig.Parse($"<TellTheModder>{lines}</TellTheModder>", mistakes);
    }

    [Fact]
    public void AllLinesAreRead()
    {
        var config = Parse("""
            <server>https://reports.example.dev/farm/</server>
            <statuses>https://example.dev/reports.json</statuses>
            <github>https://github.com/owner/farm.mod/</github>
            <discussions>https://example.dev/forum</discussions>
            <facts>Farm.Reports:Facts</facts>
            <warns>Farm.Reports:HasProblem</warns>
            <namespaces><li>Farm</li><li> Farm2 </li></namespaces>
            """, out var mistakes);
        Assert.Empty(mistakes);
        Assert.Equal("https://reports.example.dev/farm", config.Server);
        Assert.Equal("https://example.dev/reports.json", config.Statuses);
        Assert.Equal("https://github.com/owner/farm.mod/issues/new", config.Issues);
        Assert.Equal("https://example.dev/forum", config.Discussions);
        Assert.Equal(("Farm.Reports:Facts", "Farm.Reports:HasProblem"), (config.Facts, config.Warns));
        Assert.Equal(["Farm", "Farm2"], config.Namespaces);
    }

    [Theory]
    [InlineData("<server>http://reports.example.dev</server>")]
    [InlineData("<webhook>http://n8n.example.dev/webhook/1</webhook>")]
    [InlineData("<statuses>file:///c:/x</statuses>")]
    [InlineData("<github>https://github.com/owner</github>")]
    [InlineData("<github>https://github.com.evil.dev/owner/mod</github>")]
    [InlineData("<discussions>steam://run/1</discussions>")]
    [InlineData("<facts>Farm.Reports</facts>")]
    [InlineData("<sever>https://reports.example.dev</sever>")]
    public void AWrongLineIsNamedAndIgnored(string line)
    {
        var config = Parse(line, out var mistakes);
        Assert.Single(mistakes);
        Assert.All(new[] { config.Server, config.Webhook, config.Statuses, config.Issues, config.Discussions, config.Facts }, Assert.Null);
    }

    [Fact]
    public void AWebhookKeepsItsWholeAddressAndAServerGoesFirst()
    {
        const string address = "https://n8n.example.dev/webhook/a-b?key=1";
        var config = Parse($"<webhook>{address}</webhook>", out var mistakes);
        Assert.Empty(mistakes);
        Assert.Equal((null, address, address), (config.Server, config.Webhook, config.Direct));
        config = Parse($"<webhook>{address}</webhook><server>https://reports.example.dev</server>", out mistakes);
        Assert.Single(mistakes);
        Assert.Equal((null, "https://reports.example.dev"), (config.Webhook, config.Direct));
    }

    [Fact]
    public void ABrokenFileIsAMistakeAndNotAnError()
    {
        var mistakes = new List<string>();
        ReportConfig.Parse("<TellTheModder><server>", mistakes);
        Assert.Single(mistakes);
    }

    private static string Root([CallerFilePath] string file = null) => Path.GetFullPath(Path.Combine(Path.GetDirectoryName(file), ".."));

    [Fact]
    public void TheExampleOfTheGuideWorks()
    {
        string guide = File.ReadAllText(Path.Combine(Root(), "Docs/Connect.md"));
        var examples = Regex.Matches(guide, "```xml\n(<TellTheModder>.*?)```", RegexOptions.Singleline);
        Assert.NotEmpty(examples);
        foreach (Match example in examples)
        {
            var mistakes = new List<string>();
            ReportConfig.Parse(example.Groups[1].Value, mistakes);
            Assert.Empty(mistakes);
        }
    }

    [Fact]
    public void EveryLanguageHasAllTextsAndPlaceholders()
    {
        static Dictionary<string, string> Read(string folder) => XDocument.Load(Path.Combine(folder, "Keyed/TellTheModder.xml")).Root.Elements()
            .ToDictionary(e => e.Name.LocalName, e => string.Concat(Regex.Matches(e.Value, @"\{\d\}").Select(m => m.Value).Order()));
        var languages = Directory.GetDirectories(Path.Combine(Root(), "Mod/Languages"));
        var english = Read(languages.Single(l => l.EndsWith("English")));
        Assert.True(languages.Length > 1);
        Assert.All(languages, language => Assert.Equal(english, Read(language)));

        // Keys that the code asks for. "State_" is completed with the state from the server.
        var used = Directory.GetFiles(Path.Combine(Root(), "Source"), "*.cs").SelectMany(file => Regex.Matches(File.ReadAllText(file), "\\bTr\\(\"(\\w+)\"[,)]"))
            .Select(match => "TellTheModder_" + match.Groups[1].Value).Distinct();
        Assert.All(used, key => Assert.Contains(key, english.Keys));
    }
}
