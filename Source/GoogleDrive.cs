using System;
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

/// <summary>
/// Puts the files of a report into the Google Drive of the player and returns a link that everyone can open.
/// The mod can see only files that it made itself. It needs no game, so the unit tests can run it.
/// </summary>
internal sealed class GoogleDrive(string clientId, string clientSecret, string signIn, string token, string api)
{
    private const string FolderName = "Tell the Modder", FolderType = "application/vnd.google-apps.folder";
    private static readonly HttpClient Client = new() { Timeout = TimeSpan.FromMinutes(5) };

    /// <summary>The drive for this build of the mod, or null if it was built without the number of a Google app.</summary>
    internal static GoogleDrive Current { get; set; } = Create();

    // Kept only until the game closes. On the disk any other mod could read it.
    private string access;
    private DateTime expires;

    internal bool SignedIn => access != null && DateTime.UtcNow < expires;

    private static GoogleDrive Create()
    {
        string Built(string key) => typeof(GoogleDrive).Assembly.GetCustomAttributes<AssemblyMetadataAttribute>().FirstOrDefault(data => data.Key == key)?.Value ?? "";
        return Built("GoogleClientId") is { Length: > 0 } id
            ? new GoogleDrive(id, Built("GoogleClientSecret"), "https://accounts.google.com/o/oauth2/v2/auth", "https://oauth2.googleapis.com/token", "https://www.googleapis.com") : null;
    }

    /// <summary>One question to the player in the browser. Google sends the answer to a port that only this computer can reach.</summary>
    internal sealed class Question : IDisposable
    {
        internal readonly TcpListener Listener = new(IPAddress.Loopback, 0);
        internal readonly string State = Random(), Verifier = Random();
        internal string Return { get; }
        internal string Address { get; }

        internal Question(string signIn, string clientId)
        {
            Listener.Start();
            Return = $"http://127.0.0.1:{((IPEndPoint)Listener.LocalEndpoint).Port}";
            Address = $"{signIn}?client_id={Uri.EscapeDataString(clientId)}&redirect_uri={Uri.EscapeDataString(Return)}&response_type=code" +
                $"&scope={Uri.EscapeDataString("https://www.googleapis.com/auth/drive.file")}&state={State}" +
                $"&code_challenge={Url(SHA256.HashData(Encoding.ASCII.GetBytes(Verifier)))}&code_challenge_method=S256";
        }

        public void Dispose() => Listener.Stop();

        private static string Random() => Url(RandomNumberGenerator.GetBytes(32));
        private static string Url(byte[] bytes) => Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');
    }

    /// <summary>Starts to wait for the answer. The caller opens the address in the browser of the player.</summary>
    internal Question Ask() => new(signIn, clientId);

    /// <summary>Waits until the player answered in the browser. The page there shows the given text.</summary>
    internal async Task SignIn(Question question, string done, CancellationToken cancel)
    {
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(cancel);
        limit.CancelAfter(TimeSpan.FromMinutes(5));
        string code = await Answer(question, done, limit.Token).ConfigureAwait(false);
        var form = new System.Collections.Generic.Dictionary<string, string>
        {
            ["client_id"] = clientId, ["code"] = code, ["code_verifier"] = question.Verifier,
            ["grant_type"] = "authorization_code", ["redirect_uri"] = question.Return
        };
        if (clientSecret.Length > 0) form["client_secret"] = clientSecret;
        using var content = new FormUrlEncodedContent(form);
        using var answer = await Client.PostAsync(token, content, cancel).ConfigureAwait(false);
        using var json = await Read(answer, cancel).ConfigureAwait(false);
        access = json.RootElement.GetProperty("access_token").GetString();
        expires = DateTime.UtcNow.AddSeconds(json.RootElement.GetProperty("expires_in").GetInt32() - 60);
    }

    private static async Task<string> Answer(Question question, string done, CancellationToken cancel)
    {
        // Browsers also ask for an icon, and other programs may knock on the port.
        for (; ; )
        {
            using var connection = await question.Listener.AcceptTcpClientAsync(cancel).ConfigureAwait(false);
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
                bool ours = query != null && query["state"].FirstOrDefault() == question.State;
                byte[] page = Encoding.UTF8.GetBytes(ours ? $"<!doctype html><meta charset=utf-8><title>RimWorld</title><p style=\"font:20px system-ui;margin:3em\">{WebUtility.HtmlEncode(done)}" : "");
                byte[] head = Encoding.ASCII.GetBytes($"HTTP/1.1 {(ours ? "200 OK" : "404 Not Found")}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {page.Length}\r\nConnection: close\r\n\r\n");
                await stream.WriteAsync(head, limit.Token).ConfigureAwait(false);
                await stream.WriteAsync(page, limit.Token).ConfigureAwait(false);
                if (!ours) continue;
                return query["code"].FirstOrDefault() ?? throw new InvalidOperationException("Google Drive was not allowed: " + query["error"].FirstOrDefault());
            }
            catch (Exception e) when (e is IOException || e is OperationCanceledException && !cancel.IsCancellationRequested) { }
        }
    }

    /// <summary>Uploads a file and returns its link.</summary>
    internal async Task<string> Upload(string path, string name, CancellationToken cancel)
    {
        string folder = await Folder(cancel).ConfigureAwait(false);
        // Google takes files above 5 MB only in two steps.
        string place;
        using (var start = await Send(HttpMethod.Post, "/upload/drive/v3/files?uploadType=resumable&fields=id", Json(new { name, parents = new[] { folder } }), cancel).ConfigureAwait(false))
            place = start.Headers.Location?.ToString() ?? throw new InvalidOperationException("Google Drive gave no address for the file");
        using var file = new StreamContent(File.OpenRead(path));
        file.Headers.ContentType = new MediaTypeHeaderValue("application/zip");
        string id;
        using (var sent = await Send(HttpMethod.Put, place, file, cancel).ConfigureAwait(false))
        using (var json = await Read(sent, cancel).ConfigureAwait(false)) id = json.RootElement.GetProperty("id").GetString();
        using var shared = await Send(HttpMethod.Post, $"/drive/v3/files/{id}/permissions", Json(new { role = "reader", type = "anyone" }), cancel).ConfigureAwait(false);
        return $"https://drive.google.com/file/d/{id}/view";
    }

    private async Task<string> Folder(CancellationToken cancel)
    {
        string query = Uri.EscapeDataString($"name = '{FolderName}' and mimeType = '{FolderType}' and trashed = false");
        using (var found = await Send(HttpMethod.Get, $"/drive/v3/files?q={query}&fields=files(id)", null, cancel).ConfigureAwait(false))
        using (var json = await Read(found, cancel).ConfigureAwait(false))
            if (json.RootElement.GetProperty("files").EnumerateArray().FirstOrDefault() is { ValueKind: JsonValueKind.Object } first) return first.GetProperty("id").GetString();
        using var made = await Send(HttpMethod.Post, "/drive/v3/files?fields=id", Json(new { name = FolderName, mimeType = FolderType }), cancel).ConfigureAwait(false);
        using var answer = await Read(made, cancel).ConfigureAwait(false);
        return answer.RootElement.GetProperty("id").GetString();
    }

    private static StringContent Json(object value) => new(JsonSerializer.Serialize(value), Encoding.UTF8, "application/json");

    private async Task<HttpResponseMessage> Send(HttpMethod method, string address, HttpContent content, CancellationToken cancel)
    {
        using var request = new HttpRequestMessage(method, address.StartsWith('/') ? api + address : address) { Content = content };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", access);
        var answer = await Client.SendAsync(request, cancel).ConfigureAwait(false);
        if (answer.IsSuccessStatusCode) return answer;
        // The player may have taken the permission back.
        if (answer.StatusCode == HttpStatusCode.Unauthorized) access = null;
        using (answer) throw await Refusal(answer, cancel).ConfigureAwait(false);
    }

    private static async Task<JsonDocument> Read(HttpResponseMessage answer, CancellationToken cancel) => answer.IsSuccessStatusCode
        ? JsonDocument.Parse(await answer.Content.ReadAsStringAsync(cancel).ConfigureAwait(false))
        : throw await Refusal(answer, cancel).ConfigureAwait(false);

    private static async Task<Exception> Refusal(HttpResponseMessage answer, CancellationToken cancel) =>
        new HttpRequestException($"Google answered {(int)answer.StatusCode}: {ReportText.Shorten(await answer.Content.ReadAsStringAsync(cancel).ConfigureAwait(false), 500, 0)}");
}
