using System.Text.Json;
using Xunit;

namespace TellTheModder.Tests;

/// <summary>Servers of authors are older or newer than the mod of the player. The rules are in Docs/Protocol.md.</summary>
public sealed class ReportStatusTests
{
    // The name is made from the key, the same as in Server/core/status.js.
    private const string Key = "0f8fad5b-d9cb-469f-a165-70867728950e";
    private static readonly string Name = System.Convert.ToHexStringLower(
        System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes("name:" + Key)))[..32];

    private static ReportStatus Find(string issue, string more = "")
    {
        string json = $$$"""{"schema":1,"future":[],"issues":[{"issue":1,"state":"received"},{"issue":{{{issue}}},"state":"someday"{{{more}}} }],"reports":{"{{{Name}}}":{"issue":{{{issue}}},"future":1}} }""";
        return ReportStatus.Find(JsonDocument.Parse(json).RootElement, Key);
    }

    [Theory]
    [InlineData("7")]
    [InlineData("1187654321098765432")]
    [InlineData("\"FARM-12\"")]
    public void AnyTrackerCanNameItsIssues(string issue) => Assert.Equal("someday", Find(issue).State);

    [Fact]
    public void UnknownFieldsDoNoHarm()
    {
        var status = Find("7", ",\"version\":\"1.3\",\"future\":{}");
        Assert.Equal("1.3", status.Version);
        Assert.Empty(status.Messages);
    }

    [Fact]
    public void AReportThatIsNotInTheFileYetIsNoError() =>
        Assert.Null(ReportStatus.Find(JsonDocument.Parse("""{"issues":[],"reports":{}}""").RootElement, Key));
}
