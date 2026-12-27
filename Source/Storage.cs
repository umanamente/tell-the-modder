using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.Sockets;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;

namespace TellTheModder;

/// <summary>The page where the player gives permission. With a code, the player has to type it there.</summary>
internal sealed record SignInPage(string Address, string Code = null);

/// <summary>
/// A place for the files of a report in an account of the player.
/// The storages need no game, so the unit tests can run them.
/// </summary>
internal abstract class Storage(string name)
{
    protected static readonly HttpClient Client = new() { Timeout = TimeSpan.FromMinutes(30) };

    /// <summary>The storages of this build. One without the number of a registered app is missing.</summary>
    internal static IReadOnlyList<Storage> All { get; set; } = Create();

    // Kept only until the game closes. On the disk any other mod could read it.
    private string access;
    private DateTime expires;

    internal string Name => name;
    internal bool SignedIn => access != null && DateTime.UtcNow < expires;

    /// <summary>Takes only the texts of a report, no picture and no save.</summary>
    internal virtual bool OnlyTexts => false;

    private static List<Storage> Create()
    {
        string Built(string key) => typeof(Storage).Assembly.GetCustomAttributes<AssemblyMetadataAttribute>().FirstOrDefault(data => data.Key == key)?.Value ?? "";
        var all = new List<Storage>();
        if (Built("GoogleClientId") is { Length: > 0 } google) all.Add(new GoogleDrive(google, Built("GoogleClientSecret")));
        if (Built("DropboxClientId") is { Length: > 0 } dropbox) all.Add(new Dropbox(dropbox));
        if (Built("GitHubClientId") is { Length: > 0 } github) all.Add(new GitHubGist(github));
        return all;
    }

    /// <summary>Shows the page to the player and waits for the permission. The browser shows the given text at the end.</summary>
    internal abstract Task SignIn(Action<SignInPage> show, string done, CancellationToken cancel);

    /// <summary>Uploads a zip file and returns its address. Only a shared file opens for everyone with the link.</summary>
    internal abstract Task<string> Upload(string path, string name, bool share, CancellationToken cancel);

    protected void Keep(string key, int seconds) => (access, expires) = (key, DateTime.UtcNow.AddSeconds(seconds - 60));

    protected static StringContent Json(object value) => new(JsonSerializer.Serialize(value), Encoding.UTF8, "application/json");

    protected async Task<HttpResponseMessage> Send(HttpMethod method, string address, HttpContent content, CancellationToken cancel, params (string Name, string Value)[] headers)
    {
        using var request = new HttpRequestMessage(method, address) { Content = content };
        request.Headers.UserAgent.ParseAdd("TellTheModder");
        request.Headers.Accept.ParseAdd("application/json");
        if (access != null) request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", access);
        foreach (var (header, value) in headers) request.Headers.Add(header, value);
        var answer = await Client.SendAsync(request, cancel).ConfigureAwait(false);
        if (answer.IsSuccessStatusCode) return answer;
        // The player may have taken the permission back.
        if (answer.StatusCode == HttpStatusCode.Unauthorized) access = null;
        using (answer)
            throw new HttpRequestException($"{Name} answered {(int)answer.StatusCode}: {ReportText.Shorten(await answer.Content.ReadAsStringAsync(cancel).ConfigureAwait(false), 500, 0)}");
    }

    protected async Task<JsonElement> Ask(HttpMethod method, string address, HttpContent content, CancellationToken cancel, params (string Name, string Value)[] headers)
    {
        using var answer = await Send(method, address, content, cancel, headers).ConfigureAwait(false);
        using var json = JsonDocument.Parse(await answer.Content.ReadAsStringAsync(cancel).ConfigureAwait(false));
        return json.RootElement.Clone();
    }
}

/// <summary>A storage whose page returns the answer to a port that only this computer can reach.</summary>
internal abstract class BrowserStorage(string name, string clientId, string clientSecret, string signIn, string token) : Storage(name)
{
    /// <summary>The first free one is taken. 0 is any port.</summary>
    protected virtual int[] Ports => [0];
    protected abstract string Scope { get; }

    internal override async Task SignIn(Action<SignInPage> show, string done, CancellationToken cancel)
    {
        using var listener = Listen();
        string state = Random(), verifier = Random(), back = $"http://127.0.0.1:{((IPEndPoint)listener.LocalEndpoint).Port}";
        show(new SignInPage($"{signIn}?client_id={Uri.EscapeDataString(clientId)}&redirect_uri={Uri.EscapeDataString(back)}&response_type=code" +
            $"&scope={Uri.EscapeDataString(Scope)}&state={state}&code_challenge={Url(SHA256.HashData(Encoding.ASCII.GetBytes(verifier)))}&code_challenge_method=S256"));
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(cancel);
        limit.CancelAfter(TimeSpan.FromMinutes(5));
        var form = new Dictionary<string, string>
        {
            ["client_id"] = clientId, ["code"] = await Answer(listener, state, done, limit.Token).ConfigureAwait(false), ["code_verifier"] = verifier,
            ["grant_type"] = "authorization_code", ["redirect_uri"] = back
        };
        if (clientSecret.Length > 0) form["client_secret"] = clientSecret;
        using var content = new FormUrlEncodedContent(form);
        var json = await Ask(HttpMethod.Post, token, content, cancel).ConfigureAwait(false);
        Keep(json.GetProperty("access_token").GetString(), json.GetProperty("expires_in").GetInt32());
    }

    private TcpListener Listen()
    {
        for (int i = 0; ; i++)
        {
            var listener = new TcpListener(IPAddress.Loopback, Ports[i]);
            try
            {
                listener.Start();
                return listener;
            }
            catch (SocketException) when (i < Ports.Length - 1) { listener.Dispose(); }
        }
    }

    private async Task<string> Answer(TcpListener listener, string state, string done, CancellationToken cancel)
    {
        // Browsers also ask for an icon, and other programs may knock on the port.
        for (; ; )
        {
            using var connection = await listener.AcceptTcpClientAsync(cancel).ConfigureAwait(false);
            try
            {
                using var limit = CancellationTokenSource.CreateLinkedTokenSource(cancel);
                limit.CancelAfter(TimeSpan.FromSeconds(5));
                var stream = connection.GetStream();
                using var reader = new StreamReader(stream, Encoding.ASCII, false, 4096, true);
                string first = await reader.ReadLineAsync(limit.Token).ConfigureAwait(false) ?? "";
                while (await reader.ReadLineAsync(limit.Token).ConfigureAwait(false) is { Length: > 0 }) { }
                string[] request = first.Split(' ');
                var query = request.Length > 1 && request[1].Split('?', 2) is [_, var text]
                    ? text.Split('&').Select(part => part.Split('=', 2)).Where(part => part.Length == 2).ToLookup(part => part[0], part => Uri.UnescapeDataString(part[1])) : null;
                bool ours = query != null && query["state"].FirstOrDefault() == state;
                byte[] page = Encoding.UTF8.GetBytes(ours ? $"<!doctype html><meta charset=utf-8><title>RimWorld</title><p style=\"font:20px system-ui;margin:3em\">{WebUtility.HtmlEncode(done)}" : "");
                byte[] head = Encoding.ASCII.GetBytes($"HTTP/1.1 {(ours ? "200 OK" : "404 Not Found")}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {page.Length}\r\nConnection: close\r\n\r\n");
                await stream.WriteAsync(head, limit.Token).ConfigureAwait(false);
                await stream.WriteAsync(page, limit.Token).ConfigureAwait(false);
                if (!ours) continue;
                return query["code"].FirstOrDefault() ?? throw new InvalidOperationException($"{Name} was not allowed: {query["error"].FirstOrDefault()}");
            }
            catch (Exception e) when (e is IOException || e is OperationCanceledException && !cancel.IsCancellationRequested) { }
        }
    }

    private static string Random() => Url(RandomNumberGenerator.GetBytes(32));
    private static string Url(byte[] bytes) => Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');
}
