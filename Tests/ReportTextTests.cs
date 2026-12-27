using System;
using System.Text.Json;
using Xunit;

namespace TellTheModder.Tests;

public sealed class ReportTextTests
{
    private const string Error = """
        System.NullReferenceException: Object reference not set to an instance of an object
          at BigFarm.Common.PlaceThingUtility.Place (Verse.Thing t) [0x00012] in <4f1c>:0
          at BigFarm.Machines.Building_BeltConveyor.Tick () [0x00100] in <4f1c>:0
        """;

    private static string Fingerprint(string error) => ReportText.Fingerprint(error, ["BigFarm", "SmallFarm"]);
    private static string IssueAddress(string what, string facts, string error) =>
        ReportText.IssueAddress("https://github.com/owner/mod/issues/new", "my.mod-report.zip", what, facts, error);

    [Theory]
    [InlineData(@"C:\Users\Jane Doe\AppData\LocalLow\x.log", @"C:\Users\<user>\AppData\LocalLow\x.log")]
    [InlineData("C:/Users/Jane Doe/AppData", "C:/Users/<user>/AppData")]
    [InlineData("/home/jane/.config/unity3d", "/home/<user>/.config/unity3d")]
    [InlineData("/Users/jane/Library/Logs", "/Users/<user>/Library/Logs")]
    [InlineData("Machine Name: DESKTOP-42", "Machine Name: <computer>")]
    [InlineData("signed in as JANE DOE.", "signed in as <user>.")]
    [InlineData("DESKTOP-421 and Jane Doerr", "DESKTOP-421 and Jane Doerr")]
    public void NamesOfThePlayerAreRemoved(string text, string expected) =>
        Assert.Equal(expected, ReportText.Clean(text, "Jane Doe", "DESKTOP-42"));

    [Fact]
    public void ShortNamesAreRemovedOnlyFromPaths() =>
        Assert.Equal(@"C:\Users\<user>\a.txt has 3 max stacks", ReportText.Clean(@"C:\Users\max\a.txt has 3 max stacks", "max", "PC"));

    [Fact]
    public void TheSteamNameIsRemoved() =>
        Assert.Equal("Welcome <user>, GreenFrogs is another word", ReportText.Clean("Welcome greenfrog, GreenFrogs is another word", "Jane Doe", "DESKTOP-42", "GreenFrog"));

    [Fact]
    public void EqualErrorsShareAFingerprint()
    {
        string other = Error.Replace("0x00012", "0x00099").Replace("4f1c", "77aa") + "\n  at Another.Mod.Postfix ()";
        Assert.Matches("^[0-9a-f]{16}$", Fingerprint(Error));
        Assert.Equal(Fingerprint(Error), Fingerprint(other));
        Assert.NotEqual(Fingerprint(Error), Fingerprint(Error.Replace("NullReference", "InvalidCast")));
        Assert.NotEqual(Fingerprint(Error), Fingerprint(Error.Replace("PlaceThingUtility", "PlaceOther")));
        Assert.Equal("", Fingerprint(""));
        Assert.Equal("", Fingerprint("nothing useful"));
    }

    [Fact]
    public void ALinkReplacesTheRequestToDragTheFile()
    {
        string address = Uri.UnescapeDataString(ReportText.IssueAddress("https://github.com/owner/mod/issues/new", "a.zip", "x", "facts", "", "https://drive.example/1"));
        Assert.Contains("https://drive.example/1", address);
        Assert.DoesNotContain("Drag", address);
        Assert.Contains("https://drive.example/1", ReportText.Discussion("x", "facts", "", "https://drive.example/1"));
        Assert.DoesNotContain("Saved game", address);
        Assert.Contains("Saved game: https://drive.example/2", ReportText.Discussion("x", "facts", "", save: "https://drive.example/2"));
        Assert.Contains("Drag the file a.zip here.\n\nSaved game: https://drive.example/2", Uri.UnescapeDataString(ReportText.IssueAddress("https://github.com/owner/mod/issues/new", "a.zip", "x", "facts", "", save: "https://drive.example/2")));
    }

    [Fact]
    public void IssueAddressIsAlwaysShortEnoughAndComplete()
    {
        string address = IssueAddress(new string('测', 4000), "facts", Error);
        Assert.True(address.Length <= ReportText.MaxAddress);
        string text = Uri.UnescapeDataString(address);
        Assert.DoesNotContain('\uFFFD', text);
        Assert.EndsWith("my.mod-report.zip here.\n", text);
        Assert.Contains("### First error", Uri.UnescapeDataString(IssueAddress("Belt & arm #2", "facts", Error)));
    }

    [Fact]
    public void ShortenKeepsBothEnds()
    {
        Assert.Equal("abcdef", ReportText.Shorten("abcdef", 3, 3));
        string text = ReportText.Shorten("start" + new string('x', 100) + "end", 5, 3);
        Assert.StartsWith("start\n", text);
        Assert.EndsWith("\nend", text);
        Assert.Contains("100 characters", text);
    }

    // The report server wrote this file. Replies: "/reply Fixed. 谢谢!" and "/reply 1 Which arm?".
    private const string Statuses = """
        {"schema":1,"issues":[{"issue":8,"state":"received"},{"issue":7,"state":"fixed","version":"1.3.0"}],"reports":{"6355109dcae7bcb652f59c6c146f4415":{"issue":7,"replies":"kOxrQKF1HQ8pMW3g4pQ+O1B3vVpi+TFnaMqUgH/MWMSy7txfmThuzaRaYGPkySPWVoUROS7BHoSUIEgeQDZYEEO52e2AzbTa0hbRYCamm7TC344aeWAyt5/WIQFcAA4="},"9a3ebff6baf667c5cd1bde779d4c8c9d":{"issue":8}}}
        """;

    [Fact]
    public void ThePlayerFindsStateAndRepliesOfTheOwnReport()
    {
        using var file = JsonDocument.Parse(Statuses);
        ReportStatus Find(int number) => ReportStatus.Find(file.RootElement, "00000000-0000-4000-8000-00000000000" + number);
        Assert.Equal(("fixed", "1.3.0"), (Find(1).State, Find(1).Version));
        Assert.Equal([new(501, "Fixed. 谢谢!"), new(502, "Which arm?")], Find(1).Messages);
        Assert.Equal(("received", null), (Find(2).State, Find(2).Version));
        Assert.Empty(Find(2).Messages);
        Assert.Null(Find(3));
        Assert.Matches("^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$", ReportStatus.NewKey());
    }

    [Theory]
    [InlineData("https://reports.example.dev/", "https://reports.example.dev")]
    [InlineData("http://127.0.0.1:8787", "http://127.0.0.1:8787")]
    [InlineData("http://reports.example.dev", null)]
    [InlineData("file:///c:/x", null)]
    [InlineData("", null)]
    public void OnlySecureServersAreUsed(string address, string expected) => Assert.Equal(expected, ReportText.ServerAddress(address));

    [Theory]
    [InlineData("at Farm.Field.Tick ()", true)]
    [InlineData("(Farm.Field)", true)]
    [InlineData("DMD<Farm.Field::Tick>", true)]
    [InlineData("at BigFarm.Field.Tick ()", false)]
    [InlineData("at Big.Farm.Field.Tick ()", false)]
    [InlineData("Farming. Farm", false)]
    [InlineData("BigFarm.Field, then Farm.Field", true)]
    [InlineData(null, false)]
    public void AnErrorBelongsToTheModWithItsNamespace(string text, bool expected) =>
        Assert.Equal(expected, ReportText.Mentions(text, ["Farm"]));

    [Theory]
    [InlineData(@"C:\Games\RimWorld\RimWorld.dll", true)]
    [InlineData(@"c:\games\rimworld\RimWorld.dll -quicktest", true)]
    [InlineData(@"D:\Copy of the game\RimWorld.dll", false)]
    [InlineData(@"C:\Games\RimWorld\RimWorld.dll -savedatafolder=D:\My saves -quicktest", false)]
    [InlineData(null, true)]
    public void ACrashOfAnotherCopyOfTheGameIsNotTaken(string command, bool expected)
    {
        static string Log(string command) => "=== Waylith log ===\r\nVersion:   1.7\r\n" + (command == null ? "" : $"Command:   {command}\r\n") + "\r\nStarted";
        Assert.Equal(expected, ReportText.SameGame(Log(command), Log(@"C:\Games\RimWorld\RimWorld.dll")));
        Assert.True(ReportText.SameGame(Log(command), Log(command + " -NoCrashDialog")));
        Assert.True(ReportText.SameGame(Log(command), null));
    }

    [Fact]
    public void NamespacesOfTheGameAndLibrariesAreLeftOut() =>
        Assert.Equal(["Farm", "FarmTools.Core"], ReportText.Roots(["Farm.Fields", "Farm", null, "", "Verse", "System.Runtime.CompilerServices",
            "HarmonyLib", "Mono.Cecil", "MonoMod.Utils", "Multiplayer.API", "FarmTools.Core", "FarmTools.Core.UI", "Farm.Fields"]));

    [Fact]
    public void AModWithoutNamespacesHasNoErrorsOfItsOwn()
    {
        Assert.False(ReportText.Mentions(Error, []));
        Assert.Matches("^[0-9a-f]{16}$", ReportText.Fingerprint(Error, []));
    }
}
