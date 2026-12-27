using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Xunit;

namespace TellTheModder.Tests;

/// <summary>Pretended storages on this computer.</summary>
public sealed class StorageTests : IDisposable
{
    private readonly HttpListener server = new();
    private readonly string address = $"http://127.0.0.1:{FreePort()}";
    private readonly List<(string Call, string Body, string Key)> calls = [];
    private readonly string file = Path.GetTempFileName();
    private readonly GoogleDrive drive;
    private readonly Queue<string> codes = new(["authorization_pending", "slow_down"]);
    private string folders = "[]";
    private int permission = 200;

    public StorageTests()
    {
        server.Prefixes.Add(address + "/");
        server.Start();
        _ = Task.Run(Serve);
        File.WriteAllText(file, "zip");
        drive = new GoogleDrive("id-1", "", address + "/auth", address + "/token", address);
    }

    public void Dispose()
    {
        server.Close();
        File.Delete(file);
    }

    private static int FreePort()
    {
        var probe = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 0);
        probe.Start();
        int port = ((IPEndPoint)probe.LocalEndpoint).Port;
        probe.Stop();
        return port;
    }

    private async Task Serve()
    {
        while (server.IsListening)
        {
            HttpListenerContext context;
            try { context = await server.GetContextAsync(); }
            catch (Exception) { return; }
            string drop = context.Request.Headers["Dropbox-API-Arg"];
            string call = context.Request.HttpMethod + " " + context.Request.Url.AbsolutePath;
            calls.Add((call, await new StreamReader(context.Request.InputStream).ReadToEndAsync(), context.Request.Headers["Authorization"]));
            var (status, json) = call switch
            {
                "POST /token" => (200, """{"access_token":"key-1","expires_in":3600}"""),
                "GET /drive/v3/files" => (200, $$"""{"files":{{folders}}}"""),
                "POST /drive/v3/files" => (200, """{"id":"folder-1"}"""),
                "POST /upload/drive/v3/files" => (200, ""),
                "PUT /place" => (200, """{"id":"file-1"}"""),
                "POST /drive/v3/files/file-1/permissions" => (permission, "{}"),
                "POST /oauth2/token" => (200, """{"access_token":"key-2","expires_in":14400}"""),
                "POST /2/files/upload" => (200, $$"""{"path_lower":{{System.Text.Json.JsonDocument.Parse(drop).RootElement.GetProperty("path").GetRawText()}}}"""),
                "POST /2/sharing/create_shared_link_with_settings" => (200, """{"url":"https://www.dropbox.com/scl/a"}"""),
                "POST /login/device/code" => (200, """{"device_code":"d-1","user_code":"AB-12","verification_uri":"https://github.com/login/device","interval":0}"""),
                "POST /login/oauth/access_token" => (200, codes.TryDequeue(out string wait) ? $$"""{"error":"{{wait}}","interval":0}""" : """{"access_token":"key-3","expires_in":28800}"""),
                "POST /gists" => (201, """{"html_url":"https://gist.github.com/a"}"""),
                _ => (404, "")
            };
            if (call == "POST /upload/drive/v3/files") context.Response.Headers["Location"] = address + "/place";
            context.Response.StatusCode = status;
            context.Response.Close(Encoding.UTF8.GetBytes(json), false);
        }
    }

    private static Dictionary<string, string> Query(string text) =>
        text.Split('?').Last().Split('&').Select(part => part.Split('=')).ToDictionary(part => part[0], part => Uri.UnescapeDataString(part[1]));

    private async Task<Dictionary<string, string>> SignIn(Storage storage, string token, Func<Dictionary<string, string>, string> answer)
    {
        var shown = new TaskCompletionSource<SignInPage>();
        var done = storage.SignIn(shown.SetResult, "Done & <ready>", CancellationToken.None);
        var asked = Query((await shown.Task).Address);
        string back = asked["redirect_uri"];
        using var browser = new HttpClient();
        Assert.Equal(HttpStatusCode.NotFound, (await browser.GetAsync(back + "/favicon.ico")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await browser.GetAsync(back + "/?state=wrong&code=stolen")).StatusCode);
        Assert.Contains("Done &amp; &lt;ready&gt;", await browser.GetStringAsync(back + "/?" + answer(asked)));
        await done;
        var sent = Query(calls.Single(call => call.Call == "POST " + token).Body);
        Assert.Equal("code-1", sent["code"]);
        Assert.Equal(asked["code_challenge"], Convert.ToBase64String(SHA256.HashData(Encoding.ASCII.GetBytes(sent["code_verifier"]))).TrimEnd('=').Replace('+', '-').Replace('/', '_'));
        Assert.Equal(back, sent["redirect_uri"]);
        return asked;
    }

    private Task<Dictionary<string, string>> SignIn(Func<Dictionary<string, string>, string> answer) => SignIn(drive, "/token", answer);

    private static string Allow(Dictionary<string, string> asked) => $"state={asked["state"]}&code=code-1";

    [Fact]
    public async Task Uploads_into_a_new_folder_and_shares_the_file()
    {
        Assert.EndsWith("/auth/drive.file", (await SignIn(Allow))["scope"]);
        Assert.True(drive.SignedIn);
        Assert.Equal("https://drive.google.com/file/d/file-1/view", await drive.Upload(file, "a.zip", true, CancellationToken.None));
        Assert.Contains("\"parents\":[\"folder-1\"]", calls.Single(call => call.Call == "POST /upload/drive/v3/files").Body);
        Assert.Equal("zip", calls.Single(call => call.Call == "PUT /place").Body);
        Assert.Contains("anyone", calls[^1].Body);
        Assert.All(calls.Where(call => call.Call != "POST /token"), call => Assert.Equal("Bearer key-1", call.Key));
    }

    [Fact]
    public async Task A_file_for_the_player_alone_is_not_shared()
    {
        await SignIn(Allow);
        Assert.Equal("https://drive.google.com/file/d/file-1/view", await drive.Upload(file, "a.zip", false, CancellationToken.None));
        Assert.DoesNotContain(calls, call => call.Call.EndsWith("/permissions"));
        var dropbox = new Dropbox("id-2", address + "/auth", address, address);
        await dropbox.Upload(file, "b.zip", false, CancellationToken.None);
        Assert.Equal("POST /2/files/upload", calls[^1].Call);
        await Assert.ThrowsAsync<NotSupportedException>(() => new GitHubGist("id-3", address, address).Upload(file, "c.zip", false, CancellationToken.None));
    }

    [Fact]
    public async Task Uses_the_folder_of_an_earlier_report()
    {
        folders = """[{"id":"folder-0"}]""";
        await SignIn(Allow);
        await drive.Upload(file, "a.zip", true, CancellationToken.None);
        Assert.DoesNotContain(calls, call => call.Call == "POST /drive/v3/files");
        Assert.Contains("folder-0", calls.Single(call => call.Call == "POST /upload/drive/v3/files").Body);
    }

    [Fact]
    public async Task A_refusal_of_the_player_ends_the_sign_in()
    {
        await Assert.ThrowsAsync<InvalidOperationException>(() => SignIn(asked => $"state={asked["state"]}&error=access_denied"));
        Assert.False(drive.SignedIn);
    }

    [Theory]
    [InlineData(403, true)]    // a school or a company can forbid links for everyone
    [InlineData(401, false)]
    public async Task A_file_that_cannot_be_shared_is_an_error(int status, bool signedIn)
    {
        permission = status;
        await SignIn(Allow);
        await Assert.ThrowsAsync<HttpRequestException>(() => drive.Upload(file, "a.zip", true, CancellationToken.None));
        Assert.Equal(signedIn, drive.SignedIn);
    }

    [Fact]
    public async Task Dropbox_uploads_and_shares_the_file()
    {
        var dropbox = new Dropbox("id-2", address + "/auth", address, address);
        // Another program has the first port.
        using var other = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 47811);
        try { other.Start(); } catch (System.Net.Sockets.SocketException) { }
        var asked = await SignIn(dropbox, "/oauth2/token", Allow);
        Assert.EndsWith(":47812", asked["redirect_uri"]);
        Assert.Equal("https://www.dropbox.com/scl/a", await dropbox.Upload(file, "ä 1.zip", true, CancellationToken.None));
        Assert.Equal("zip", calls.Single(call => call.Call == "POST /2/files/upload").Body);
        Assert.Contains("1.zip", calls[^1].Body);
        Assert.Contains("public", calls[^1].Body);
        Assert.Equal("Bearer key-2", calls[^1].Key);
    }

    [Fact]
    public async Task GitHub_waits_for_the_code_and_takes_only_texts()
    {
        var github = new GitHubGist("id-3", address, address);
        SignInPage shown = null;
        await github.SignIn(page => shown = page, "", CancellationToken.None);
        Assert.Equal(new SignInPage("https://github.com/login/device", "AB-12"), shown);
        Assert.Equal(3, calls.Count(call => call.Call == "POST /login/oauth/access_token"));
        File.Delete(file);
        using (var zip = ZipFile.Open(file, ZipArchiveMode.Create))
        {
            foreach (var (name, text) in new[] { ("Player.log", "log"), ("settings/a.xml", "<a/>"), ("empty.txt", " "), ("screenshot.jpg", "x"), ("save.rws", "x") })
            {
                using var writer = new StreamWriter(zip.CreateEntry(name).Open());
                writer.Write(text);
            }
        }
        Assert.Equal("https://gist.github.com/a", await github.Upload(file, "a.zip", true, CancellationToken.None));
        using var sent = System.Text.Json.JsonDocument.Parse(calls[^1].Body);
        Assert.False(sent.RootElement.GetProperty("public").GetBoolean());
        Assert.Equal(["Player.log", "settings-a.xml"], sent.RootElement.GetProperty("files").EnumerateObject().Select(one => one.Name));
        Assert.Equal("Bearer key-3", calls[^1].Key);
    }

    [Fact]
    public async Task A_refusal_on_GitHub_ends_the_sign_in()
    {
        codes.Clear();
        codes.Enqueue("access_denied");
        var github = new GitHubGist("id-3", address, address);
        await Assert.ThrowsAsync<InvalidOperationException>(() => github.SignIn(_ => { }, "", CancellationToken.None));
        Assert.False(github.SignedIn);
    }
}
