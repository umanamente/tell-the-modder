using System.IO;
using System.Linq;
using System.Xml.Linq;
using Xunit;

namespace TellTheModder.Tests;

public sealed class ModDatabaseTests
{
    private static ModDatabase Sample()
    {
        var database = new ModDatabase();
        database.Add("""<mods><mod steam="20" package="b.copy" github="" /><mod steam="40" package="d" reports="no" /></mods>""");
        database.Add("""
            <mods>
              <mod steam="10" package="A.First" github="first/mod" />
              <mod steam="20" package="b.copy" github="wrong/mod" />
              <mod steam="30" package="c" github="quiet/mod" issues="closed" />
              <mod steam="50" package="e" github="copy/mod" sure="no" />
            </mods>
            """);
        return database;
    }

    [Theory]
    [InlineData("10", "other", null, "first/mod")]
    [InlineData("", "a.first", null, "first/mod")]                                   // a mod outside the Workshop
    [InlineData("99", "a.first", null, null)]                                        // a copy with the package id of the original
    [InlineData("20", "b.copy", "https://github.com/x/y", null)]                     // a correction wins over all
    [InlineData("30", "c", "https://github.com/quiet/mod", null)]                    // no issues there
    [InlineData("99", "x", "https://github.com/Own/Repo-1/wiki", "Own/Repo-1")]
    [InlineData("99", "x", "https://github.com/own/repo.git", "own/repo")]
    [InlineData("99", "x", "https://github.com/First/Mod", null)]                    // the repository of another mod
    [InlineData("99", "x", "https://github.com/own", null)]
    [InlineData("99", "x", "https://steamcommunity.com/?u=github.com/a/b", null)]
    [InlineData("99", "x", null, null)]
    public void Finds_the_repository(string steam, string package, string url, string expected) =>
        Assert.Equal(expected, Sample().Repository(steam, package, url).Name);

    [Theory]
    [InlineData("10", "a.first", null, true)]
    [InlineData("50", "e", null, false)]
    [InlineData("99", "x", "https://github.com/own/repo", false)]                    // often the page of the first author
    public void Tells_whether_the_repository_is_sure(string steam, string package, string url, bool expected) =>
        Assert.Equal(expected, Sample().Repository(steam, package, url).Sure);

    [Fact]
    public void An_author_can_refuse_reports()
    {
        Assert.False(Sample().Find("40", "d").Reports);
        Assert.True(Sample().Find("10", "").Reports);
        Assert.Null(Sample().Find("99", "x"));
    }

    [Theory]
    [InlineData("Found.xml", 500)]
    [InlineData("Corrections.xml", 1)]
    public void The_files_are_complete(string name, int atLeast)
    {
        string folder = Directory.GetCurrentDirectory();
        while (!Directory.Exists(Path.Combine(folder, "Mod", "Database"))) folder = Path.GetDirectoryName(folder);
        var lines = XDocument.Load(Path.Combine(folder, "Mod", "Database", name)).Root.Elements().ToList();
        Assert.True(lines.Count >= atLeast);
        Assert.All(lines, line => Assert.Matches("^([\\w-]+/[\\w.-]+)?$", line.Attribute("github")?.Value ?? ""));
        var numbers = lines.Select(line => line.Attribute("steam")?.Value).Where(number => number != null).ToList();
        Assert.Equal(numbers.Count, numbers.Distinct().Count());
        Assert.All(numbers, number => Assert.Matches("^\\d{6,12}$", number));
        // Almost every mod names Harmony among its dependencies, which is not its own package id.
        Assert.All(lines.Where(line => line.Attribute("package")?.Value == "brrainz.harmony"), line => Assert.Equal("2009463077", line.Attribute("steam").Value));
    }
}
