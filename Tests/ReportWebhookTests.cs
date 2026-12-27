using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Xunit;

namespace TellTheModder.Tests;

/// <summary>A pretended receiver instead of the network.</summary>
public sealed class ReportWebhookTests : IDisposable
{
    private const string Address = "https://n8n.example.dev/webhook/1?key=2", Discord = "https://discord.com/api/webhooks/1/abc";
    private readonly string file = Path.GetTempFileName();
    private readonly Receiver receiver = new();
    private readonly Dictionary<string, string> report = new()
    {
        ["schema"] = "1", ["title"] = "Лента стоит", ["text"] = "Лента стоит\n``` @everyone", ["mod"] = "test.farm", ["modVersion"] = "2", ["contact"] = "", ["firstError"] = "NullReferenceException"
    };

    private sealed class Receiver : HttpMessageHandler
    {
        internal readonly List<(string Address, string Type, string Body)> Calls = [];
        internal readonly Queue<(HttpStatusCode Status, string Text)> Answers = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancel)
        {
            Calls.Add((request.RequestUri.AbsoluteUri, request.Content.Headers.ContentType.ToString(), Encoding.UTF8.GetString(await request.Content.ReadAsByteArrayAsync(cancel))));
            var (status, text) = Answers.Count > 0 ? Answers.Dequeue() : (HttpStatusCode.OK, "");
            return new HttpResponseMessage(status) { Content = new StringContent(text) };
        }
    }

    public ReportWebhookTests() => File.WriteAllText(file, "zip-content");

    public void Dispose() => File.Delete(file);

    private Task<bool> Send(string address, string path) => ReportWebhook.Send(new HttpClient(receiver), address, report, path, CancellationToken.None);

    private JsonElement Message(int call)
    {
        string body = receiver.Calls[call].Body;
        int start = body.IndexOf('{');
        return JsonDocument.Parse(body[start..(body.IndexOf("\r\n--", start, StringComparison.Ordinal))]).RootElement;
    }

    [Fact]
    public async Task OneRequestHoldsTheFieldsAndTheFile()
    {
        Assert.True(await Send(Address, file));
        var (address, type, body) = Assert.Single(receiver.Calls);
        Assert.Equal(Address, address);
        Assert.Matches("^multipart/form-data; boundary=[\\w-]+$", type);
        Assert.Contains("name=\"text\"\r\n\r\nЛента стоит\n``` @everyone\r\n", body);
        Assert.Contains($"name=\"archive\"; filename=\"{Path.GetFileName(file)}\"\r\nContent-Type: application/zip\r\n\r\nzip-content\r\n", body);
    }

    [Fact]
    public async Task AFileThatIsTooLargeIsToldAndOtherErrorsFail()
    {
        receiver.Answers.Enqueue((HttpStatusCode.RequestEntityTooLarge, ""));
        Assert.False(await Send(Address, file));
        receiver.Answers.Enqueue((HttpStatusCode.RequestEntityTooLarge, ""));
        await Assert.ThrowsAsync<HttpRequestException>(() => Send(Address, null));
        receiver.Answers.Enqueue((HttpStatusCode.NotFound, ""));
        await Assert.ThrowsAsync<HttpRequestException>(() => Send(Address, file));
    }

    [Fact]
    public async Task DiscordGetsAMessageThatCallsNobody()
    {
        Assert.True(await Send(Discord, file));
        Assert.Equal(Discord + "?wait=true", receiver.Calls[0].Address);
        Assert.Contains("name=\"files[0]\"", receiver.Calls[0].Body);
        var message = Message(0);
        Assert.Empty(message.GetProperty("allowed_mentions").GetProperty("parse").EnumerateArray());
        string text = message.GetProperty("embeds")[0].GetProperty("description").GetString();
        Assert.Equal(3, text.Split("```").Length);
        Assert.Contains("Mod: test.farm 2", text);
        Assert.DoesNotContain("Contact", text);
    }

    [Fact]
    public async Task AForumOfDiscordGetsATitle()
    {
        receiver.Answers.Enqueue((HttpStatusCode.BadRequest, """{"code":220001}"""));
        Assert.True(await Send(Discord, file));
        Assert.Equal("Лента стоит", Message(1).GetProperty("thread_name").GetString());
        receiver.Answers.Enqueue((HttpStatusCode.BadRequest, "no"));
        await Assert.ThrowsAsync<HttpRequestException>(() => Send(Discord, file));
    }

    [Fact]
    public void ALongReportFitsIntoDiscord()
    {
        foreach (string name in new[] { "title", "text", "firstError" }) report[name] = string.Concat(Enumerable.Repeat("🐞", 3000));
        var embed = JsonDocument.Parse(ReportWebhook.Discord(report, true)["payload_json"]).RootElement;
        Assert.InRange(embed.GetProperty("embeds")[0].GetProperty("description").GetString().Length, 1, 4096);
        Assert.InRange(embed.GetProperty("thread_name").GetString().Length, 1, 100);
    }
}
