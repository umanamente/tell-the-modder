using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;

namespace TellTheModder;

/// <summary>
/// Sends a report as one request to an address of the author, for example n8n or Discord. Docs/Connect.md describes the request.
/// It needs no game, so the unit tests can run it.
/// </summary>
internal static class ReportWebhook
{
    // Discord names this code when the channel is a forum, where every message needs a title.
    private const int Forum = 220001;

    /// <summary>Returns false if the file is too large for the receiver.</summary>
    internal static async Task<bool> Send(HttpClient client, string address, IReadOnlyDictionary<string, string> report, string file, CancellationToken cancel)
    {
        bool discord = IsDiscord(address);
        var fields = discord ? Discord(report, false) : report;
        using var answer = await Post(client, discord ? WithWait(address) : address, fields, file, discord, cancel).ConfigureAwait(false);
        if (answer.StatusCode == HttpStatusCode.RequestEntityTooLarge && file != null) return false;
        if (discord && answer.StatusCode == HttpStatusCode.BadRequest && Code(await answer.Content.ReadAsStringAsync(cancel).ConfigureAwait(false)) == Forum)
        {
            using var second = await Post(client, WithWait(address), Discord(report, true), file, true, cancel).ConfigureAwait(false);
            if (second.StatusCode == HttpStatusCode.RequestEntityTooLarge && file != null) return false;
            second.EnsureSuccessStatusCode();
            return true;
        }
        answer.EnsureSuccessStatusCode();
        return true;
    }

    internal static bool IsDiscord(string address) =>
        Regex.IsMatch(address, @"^https://(?:(?:canary|ptb)\.)?discord(?:app)?\.com/api/(?:v\d+/)?webhooks/", RegexOptions.CultureInvariant);

    // Without "wait" Discord answers before it has looked at the message.
    private static string WithWait(string address) => address + (address.Contains('?') ? "&" : "?") + "wait=true";

    private static async Task<HttpResponseMessage> Post(HttpClient client, string address, IReadOnlyDictionary<string, string> fields, string file, bool discord, CancellationToken cancel)
    {
        string boundary = "report-" + Guid.NewGuid().ToString("N");
        using var content = new MultipartFormDataContent(boundary);
        // Some receivers do not understand the quotes that .NET puts around the boundary.
        content.Headers.ContentType = MediaTypeHeaderValue.Parse("multipart/form-data; boundary=" + boundary);
        foreach (var (name, value) in fields)
        {
            var part = new ByteArrayContent(Encoding.UTF8.GetBytes(value));
            part.Headers.ContentDisposition = new("form-data") { Name = $"\"{name}\"" };
            content.Add(part);
        }
        if (file != null)
        {
            var part = new StreamContent(new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read));
            part.Headers.ContentDisposition = new("form-data") { Name = discord ? "\"files[0]\"" : "\"archive\"", FileName = $"\"{Path.GetFileName(file)}\"" };
            part.Headers.ContentType = new("application/zip");
            content.Add(part);
        }
        return await client.PostAsync(address, content, cancel).ConfigureAwait(false);
    }

    /// <summary>The message for Discord. Inside a fence it shows no links and calls nobody.</summary>
    internal static IReadOnlyDictionary<string, string> Discord(IReadOnlyDictionary<string, string> report, bool forum)
    {
        string Line(string title, string name) => report.GetValueOrDefault(name) is { Length: > 0 } value ? $"\n{title}: {value}" : "";
        string error = report.GetValueOrDefault("firstError", "");
        string text = Cut(report["text"], 1800) + "\n" + Line("Mod", "mod") + (report.GetValueOrDefault("modVersion") is { Length: > 0 } version ? " " + version : "")
            + Line("Game", "gameVersion") + Line("System", "system") + Line("Contact", "contact") + Line("Steam", "steam") + Line("Saved game", "save")
            + (error.Length > 0 ? "\n\nFirst error:\n" + Cut(error, 1200) : "");
        var message = new Dictionary<string, object>
        {
            ["embeds"] = new[] { new { title = Cut(report["title"], 200), description = $"```text\n{Cut(text.Trim(), 3900).Replace("```", "'''")}\n```", color = 0xe8891c } },
            ["allowed_mentions"] = new { parse = Array.Empty<string>() }
        };
        if (forum) message["thread_name"] = Cut(report["title"], 100);
        return new Dictionary<string, string> { ["payload_json"] = JsonSerializer.Serialize(message) };
    }

    private static int Code(string answer)
    {
        try
        {
            using var json = JsonDocument.Parse(answer);
            return json.RootElement.ValueKind == JsonValueKind.Object && json.RootElement.TryGetProperty("code", out var code) && code.TryGetInt32(out int number) ? number : 0;
        }
        catch (JsonException) { return 0; }
    }

    private static string Cut(string text, int most)
    {
        if (text.Length <= most) return text;
        int end = char.IsHighSurrogate(text[most - 2]) ? most - 2 : most - 1;
        return text[..end] + "…";
    }
}
