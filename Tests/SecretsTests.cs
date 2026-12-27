using System.IO;
using System.Text;
using Xunit;

namespace TellTheModder.Tests;

public sealed class SecretsTests
{
    private const string Key = "AbC9dEfGh1JkLmN0pQrStUv3";
    private const string Settings = $"""
        <?xml version="1.0" encoding="utf-8"?>
        <!DOCTYPE SettingsBlock [<!-- Doctype --><!ENTITY own "Doctype">]>
        <!-- Comment -->
        <?note Instruction?>
        <SettingsBlock>
          <ModSettings Class="RimTalk.RimTalkSettings">
            <isEnabled>True</isEnabled>
            <interval>7</interval>
            <scale>0.75</scale>
            <color>(0.5, 1, 1, 1)</color>
            <range>1~3.5</range>
            <hotKey>BackQuote</hotKey>
            <simpleApiKey>{Key}</simpleApiKey>
            <pin>12345678901234567890</pin>
            <card>1234 5678 9012 3456</card>
            <server note="my flat">https://user:pass@example.org</server>
            <cloudConfigs><li><password>MyCat</password><password>Mittens!</password></li></cloudConfigs>
            <Kitchen_of_Ann>7</Kitchen_of_Ann>
            <!-- Comment -->
            <a><![CDATA[Cdata]]></a>
            <b>Mixed<c>1</c>Mixed</b>
            <e>&own;</e>
            <password>8642</password>
            <empty IsNull="True" />
          </ModSettings>
        </SettingsBlock>
        """;

    [Fact]
    public void SettingsKeepOnlySwitchesAndNumbers()
    {
        string clean = Secrets.Settings(Settings, name => name != "Kitchen_of_Ann");
        foreach (string kept in new[] { "<isEnabled>True<", "<interval>7<", "<scale>0.75<", "<color>(0.5, 1, 1, 1)<", "<range>1~3.5<", "<empty />" })
            Assert.Contains(kept, clean);
        foreach (string secret in new[] { Key, "12345678901234567890", "1234 5678", "example.org", "MyCat", "Mittens", "my flat", "BackQuote", "Kitchen", "Comment", "Doctype", "Instruction", "Mixed", "Cdata", "8642" })
            Assert.DoesNotContain(secret, clean);
        Assert.Contains("<simpleApiKey>[hidden, 24 characters]<", clean);
    }

    [Fact]
    public void BrokenSettingsAreLeftOut() => Assert.DoesNotContain(Key, Secrets.Settings("<a><key>" + Key, _ => true));

    [Fact]
    public void SecretsOfTheSettingsAreRemovedFromTheLog()
    {
        string clean = Secrets.Parse(Settings).Clean($"Sent {Key} and Mittens! BackQuote is pressed 7 times");
        Assert.Equal("Sent <hidden> and <hidden> BackQuote is pressed 7 times", clean);
    }

    [Theory]
    [InlineData("GET https://api.example.org/v1?key=abcdefgh12&x=1", "GET https://api.example.org/v1?key=<hidden>&x=1")]
    [InlineData("Authorization: Bearer abcdefgh12", "Authorization: Bearer <hidden>")]
    [InlineData("{\"apiKey\": \"abcdefgh12\"}", "{\"apiKey\": \"<hidden>\"}")]
    [InlineData("used sk-proj-abcdefghijklmnop1234", "used <hidden>")]
    [InlineData("mscorlib, Version=4.0.0.0, PublicKeyToken=b77a5c561934e089", "mscorlib, Version=4.0.0.0, PublicKeyToken=b77a5c561934e089")]
    [InlineData("  at BigFarm.Machines.Building_Belt.Tick () [0x00100] in <4f1c>:0", "  at BigFarm.Machines.Building_Belt.Tick () [0x00100] in <4f1c>:0")]
    [InlineData("mail to ann.b@example.org now", "mail to <hidden> now")]
    [InlineData("user 76561198000000001 joined", "user <hidden> joined")]
    [InlineData("open ftp://ann:cat@example.org/x", "open ftp://<hidden>@example.org/x")]
    [InlineData("http://192.168.1.5:80/a and 10.0.0.7:25565, version 1.7.50.2", "http://<hidden>:80/a and <hidden>:25565, version 1.7.50.2")]
    [InlineData("maxTokens: 4096", "maxTokens: 4096")]
    public void KeysThatNoSettingsNameAreRemoved(string text, string expected) => Assert.Equal(expected, Secrets.None.Clean(text));

    [Fact]
    public void ASaveLosesOnlyTheSecrets()
    {
        Assert.Equal($"<savegame>\n<name>Ann</name>\n<key>hidden</key>\n", Copy(Encoding.UTF8.GetBytes($"<savegame>\n<name>Ann</name>\n<key>{Key}</key>\n")).Replace("\r", ""));
        byte[] packed = [0x1F, 0x8B, 0xFF, 0x00, 0x0A, 0x0D];
        using var target = new MemoryStream();
        Secrets.Parse(Settings).Copy(new MemoryStream(packed), target);
        Assert.Equal(packed, target.ToArray());
    }

    [Fact]
    public void ASaveIsCleanedLikeTheLogAndStaysReadable()
    {
        string save = $"""
            <savegame>
              <nick>ann.b@example.org</nick>
              <id>76561198000000001</id>
              <note>http://ann:cat@example.org and 10.0.0.7:25565 and sk-proj-abcdefghijklmnop1234</note>
              <path>C:\\Users\\Jane Doe\\x</path>
              <quoted>Tom&amp;Jerry99</quoted>
              <hotKey>BackQuote</hotKey>
              <def>Building_TokenMachine</def>
              <pos>(12, 0, 7)</pos>
              <grid>{new string('A', 200000)}/+==</grid>
            </savegame>
            """;
        using var target = new MemoryStream();
        Secrets.Parse("<a><password>Tom&amp;Jerry99</password></a>").Copy(new MemoryStream(Encoding.UTF8.GetBytes(save)), target);
        string clean = Encoding.UTF8.GetString(target.ToArray()).TrimStart('\uFEFF');
        foreach (string gone in new[] { "ann", "cat@", "76561198000000001", "10.0.0.7", "sk-proj", "Jane", "Jerry" }) Assert.DoesNotContain(gone, clean);
        Assert.Contains("<id>00000000000000000</id>", clean);
        foreach (string kept in new[] { "<hotKey>BackQuote<", "<def>Building_TokenMachine<", "<pos>(12, 0, 7)<", "AAAA/+==" }) Assert.Contains(kept, clean);
        System.Xml.Linq.XDocument.Parse(clean);
    }

    private static string Copy(byte[] save)
    {
        using var target = new MemoryStream();
        Secrets.Parse(Settings).Copy(new MemoryStream(save), target);
        return Encoding.UTF8.GetString(target.ToArray()).TrimStart('\uFEFF');
    }
}
