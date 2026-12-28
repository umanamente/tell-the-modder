using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;

namespace TellTheModder;

/// <summary>Sends a report. Called only after the player pressed the button.</summary>
internal static class ReportServer
{
    private static readonly HttpClient Client = CreateClient();

    internal readonly record struct Receipt(long Id, string Key, bool Files);

    /// <summary>What the server takes now. An older server does not name the size of the files.</summary>
    internal sealed record Health(bool Accepts, long ArchiveBytes);

    private static readonly Health Closed = new(false, ReportData.MaxArchive);

    internal sealed class LimitException : Exception { }

    /// <summary>Tells whether the server would accept a report of this player now.</summary>
    internal static async Task<Health> Ask(ReportMod mod, CancellationToken cancel)
    {
        // Only a report can show whether a webhook works.
        if (mod.Config.Server == null) return Closed with { Accepts = mod.Config.Webhook != null };
        try
        {
            using var limit = CancellationTokenSource.CreateLinkedTokenSource(cancel);
            limit.CancelAfter(TimeSpan.FromSeconds(10));
            using var answer = JsonDocument.Parse(await Client.GetStringAsync(mod.Config.Server + "/v1/health", limit.Token).ConfigureAwait(false));
            return new(answer.RootElement.GetProperty("accepts").GetBoolean(),
                answer.RootElement.TryGetProperty("archiveBytes", out var size) ? size.GetInt64() : ReportData.MaxArchive);
        }
        catch (Exception) { return Closed; }
    }

    /// <summary>The file with the states of all reports.</summary>
    internal static async Task<JsonDocument> Statuses(ReportMod mod)
    {
        // A local test server has its own reports.
        if (mod.Config.Statuses != null && !new Uri(mod.Config.Server).IsLoopback)
        {
            try
            {
                using var limit = new CancellationTokenSource(TimeSpan.FromSeconds(20));
                return JsonDocument.Parse(await Client.GetStringAsync(mod.Config.Statuses, limit.Token).ConfigureAwait(false));
            }
            // Some networks block GitHub.
            catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { }
        }
        return JsonDocument.Parse(await Client.GetStringAsync(mod.Config.Server + "/v1/statuses").ConfigureAwait(false));
    }

    internal static async Task Answer(ReportMod mod, ReportInbox.Entry entry, string text, CancellationToken cancel)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, $"{mod.Config.Server}/v1/reports/{entry.Id}/messages");
        request.Headers.Add("x-reply-key", entry.Key);
        request.Content = new StringContent(text, Encoding.UTF8, "text/plain");
        using var answer = await Client.SendAsync(request, cancel).ConfigureAwait(false);
        answer.EnsureSuccessStatusCode();
    }

    private static HttpClient CreateClient()
    {
        var client = new HttpClient { Timeout = TimeSpan.FromMinutes(3) };
        client.DefaultRequestHeaders.UserAgent.ParseAdd("TellTheModder/" + typeof(ReportServer).Assembly.GetName().Version.ToString(3));
        return client;
    }

    internal static async Task<Receipt> Send(ReportData data, CancellationToken cancel)
    {
        string key = ReportStatus.NewKey();
        var report = Fields(data).ToDictionary(field => field.Key, field => (object)field.Value);
        (report["schema"], report["key"]) = (1, key);
        string json = JsonSerializer.Serialize(report);
        using var content = new StringContent(json, Encoding.UTF8, "application/json");
        using var answer = await Client.PostAsync(data.About.Config.Server + "/v1/reports", content, cancel).ConfigureAwait(false);
        if (answer.StatusCode == HttpStatusCode.TooManyRequests) throw new LimitException();
        answer.EnsureSuccessStatusCode();
        using var receipt = JsonDocument.Parse(await answer.Content.ReadAsStringAsync(cancel).ConfigureAwait(false));
        long id = receipt.RootElement.GetProperty("id").GetInt64();
        bool files = await SendFiles(data, id, receipt.RootElement.GetProperty("uploadKey").GetString(), cancel).ConfigureAwait(false);
        return new Receipt(id, key, files);
    }

    private static Dictionary<string, string> Fields(ReportData data) => new()
    {
        ["text"] = data.What,
        ["contact"] = data.Contact,
        ["steam"] = data.Steam,
        ["mod"] = data.About.Id,
        ["modVersion"] = data.Mod,
        ["gameVersion"] = data.Game,
        ["system"] = data.System,
        ["language"] = data.Language,
        ["selected"] = data.Selected,
        ["firstError"] = data.FirstError,
        ["fingerprint"] = data.Fingerprint,
        ["summary"] = data.Summary
    };

    /// <summary>Sends everything to a webhook in one request. What is too large for it is left out: first the save, then all files.</summary>
    internal static async Task<(bool Files, bool Save)> SendToWebhook(ReportData data, bool hasSave, CancellationToken cancel)
    {
        var report = Fields(data);
        report["schema"] = "1";
        report["title"] = ReportText.Title(data.What.Length > 0 ? data.What : data.FirstError);
        report["modName"] = data.About.Name;
        string address = data.About.Config.Webhook;
        if (await ReportWebhook.Send(Client, address, report, data.About.Archive, cancel).ConfigureAwait(false)) return (true, hasSave);
        if (hasSave && !data.Pack(0) && await ReportWebhook.Send(Client, address, report, data.About.Archive, cancel).ConfigureAwait(false)) return (true, false);
        await ReportWebhook.Send(Client, address, report, null, cancel).ConfigureAwait(false);
        return (false, false);
    }

    // The text has arrived by now, so lost files do not make the report fail.
    private static async Task<bool> SendFiles(ReportData data, long id, string key, CancellationToken cancel)
    {
        for (int attempt = 0; attempt < 2; attempt++)
        {
            try
            {
                using var request = new HttpRequestMessage(HttpMethod.Put, $"{data.About.Config.Server}/v1/reports/{id}/archive");
                request.Headers.Add("x-upload-key", key);
                request.Content = new StreamContent(File.OpenRead(data.About.Archive));
                request.Content.Headers.ContentType = new MediaTypeHeaderValue("application/zip");
                using var answer = await Client.SendAsync(request, cancel).ConfigureAwait(false);
                if (answer.IsSuccessStatusCode) return true;
            }
            catch (Exception e) when (e is HttpRequestException or IOException || e is TaskCanceledException && !cancel.IsCancellationRequested) { }
        }
        return false;
    }
}
