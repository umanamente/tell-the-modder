using System;
using System.Collections.Concurrent;
using System.Net;
using System.Net.Http;
using System.Text.Json;
using System.Threading.Tasks;

namespace TellTheModder;

/// <summary>
/// Whether somebody still reads the GitHub page of a mod. It needs no game, so the unit tests can run it.
/// GitHub answers these questions without an account, but only 60 of them in an hour.
/// </summary>
/// <param name="LastCommit">Newest commit of the main branch.</param>
/// <param name="Open">Open issues and pull requests together.</param>
/// <param name="Closed">Whether the page is gone or takes no issues.</param>
internal sealed record RepositoryState(DateTime LastCommit, int Open, bool Closed)
{
    // Of 5148 repositories of mods that take issues, 81 are over both limits.
    internal const int QuietMonths = 18, ManyOpen = 5;

    private static readonly HttpClient Client = new() { Timeout = TimeSpan.FromSeconds(10) };
    private static readonly ConcurrentDictionary<string, RepositoryState> Known = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>The check inside the game replaces it.</summary>
    internal static string Api { get; set; } = "https://api.github.com";

    /// <summary>A quiet page without open questions can simply belong to a finished mod.</summary>
    internal bool Abandoned(DateTime now) => !Closed && Open >= ManyOpen && LastCommit.AddMonths(QuietMonths) < now;

    /// <summary>Asks GitHub in the background, once for each repository. The result is null if GitHub does not answer.</summary>
    internal static Task<RepositoryState> Of(string repository) => Task.Run(async () =>
    {
        if (Known.TryGetValue(repository, out var known)) return known;
        try { return Known[repository] = await Ask(repository).ConfigureAwait(false); }
        // Without an answer the player sees the page as before.
        catch (Exception) { return null; }
    });

    private static async Task<RepositoryState> Ask(string repository)
    {
        string address = $"{Api}/repos/{repository}";
        var (status, page) = await Get(address).ConfigureAwait(false);
        if (status == HttpStatusCode.NotFound) return new(default, 0, true);
        int open = page.GetProperty("open_issues_count").GetInt32();
        if (page.GetProperty("archived").GetBoolean() || !page.GetProperty("has_issues").GetBoolean()) return new(default, open, true);
        // The page itself knows only the last push, and that also counts pull requests of other people.
        var (_, commits) = await Get(address + "/commits?per_page=1").ConfigureAwait(false);
        return new(commits[0].GetProperty("commit").GetProperty("committer").GetProperty("date").GetDateTime(), open, false);
    }

    private static async Task<(HttpStatusCode Status, JsonElement Json)> Get(string address)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, address);
        request.Headers.UserAgent.ParseAdd("TellTheModder");
        using var answer = await Client.SendAsync(request).ConfigureAwait(false);
        if (answer.StatusCode != HttpStatusCode.NotFound) answer.EnsureSuccessStatusCode();
        using var json = JsonDocument.Parse(await answer.Content.ReadAsStringAsync().ConfigureAwait(false));
        return (answer.StatusCode, json.RootElement.Clone());
    }
}
