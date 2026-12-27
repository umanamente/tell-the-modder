using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Xunit;

namespace RimBugReports.Tests;

/// <summary>A pretended Google on this computer.</summary>
public sealed class GoogleDriveTests : IDisposable
{
    private readonly HttpListener google = new();
    private readonly string address = $"http://127.0.0.1:{FreePort()}";
    private readonly List<(string Call, string Body, string Key)> calls = [];
    private readonly string file = Path.GetTempFileName();
    private readonly GoogleDrive drive;
    private string folders = "[]";
    private int permission = 200;

    public GoogleDriveTests()
    {
        google.Prefixes.Add(address + "/");
        google.Start();
        _ = Task.Run(Serve);
        File.WriteAllText(file, "zip");
        drive = new GoogleDrive("id-1", "", address + "/auth", address + "/token", address);
    }

    public void Dispose()
    {
        google.Close();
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
        while (google.IsListening)
        {
            HttpListenerContext context;
            try { context = await google.GetContextAsync(); }
            catch (Exception) { return; }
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
                _ => (404, "")
            };
            if (call == "POST /upload/drive/v3/files") context.Response.Headers["Location"] = address + "/place";
            context.Response.StatusCode = status;
            context.Response.Close(Encoding.UTF8.GetBytes(json), false);
        }
    }

    private static Dictionary<string, string> Query(string text) =>
        text.Split('?').Last().Split('&').Select(part => part.Split('=')).ToDictionary(part => part[0], part => Uri.UnescapeDataString(part[1]));

    private async Task SignIn(Func<Dictionary<string, string>, string> answer)
    {
        using var question = drive.Ask();
        var asked = Query(question.Address);
        var done = drive.SignIn(question, "Done & <ready>", CancellationToken.None);
        using var browser = new HttpClient();
        Assert.Equal(HttpStatusCode.NotFound, (await browser.GetAsync(question.Return + "/favicon.ico")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await browser.GetAsync(question.Return + "/?state=wrong&code=stolen")).StatusCode);
        Assert.Contains("Done &amp; &lt;ready&gt;", await browser.GetStringAsync(question.Return + "/?" + answer(asked)));
        await done;
        var sent = Query(calls.Single(call => call.Call == "POST /token").Body);
        Assert.Equal("code-1", sent["code"]);
        Assert.Equal(asked["code_challenge"], Convert.ToBase64String(SHA256.HashData(Encoding.ASCII.GetBytes(sent["code_verifier"]))).TrimEnd('=').Replace('+', '-').Replace('/', '_'));
        Assert.EndsWith("/auth/drive.file", asked["scope"]);
        Assert.Equal(asked["redirect_uri"], sent["redirect_uri"]);
    }

    [Fact]
    public async Task Uploads_into_a_new_folder_and_shares_the_file()
    {
        await SignIn(asked => $"state={asked["state"]}&code=code-1");
        Assert.True(drive.SignedIn);
        Assert.Equal("https://drive.google.com/file/d/file-1/view", await drive.Upload(file, "a.zip", CancellationToken.None));
        Assert.Contains("\"parents\":[\"folder-1\"]", calls.Single(call => call.Call == "POST /upload/drive/v3/files").Body);
        Assert.Equal("zip", calls.Single(call => call.Call == "PUT /place").Body);
        Assert.Contains("anyone", calls[^1].Body);
        Assert.All(calls.Where(call => call.Call != "POST /token"), call => Assert.Equal("Bearer key-1", call.Key));
    }

    [Fact]
    public async Task Uses_the_folder_of_an_earlier_report()
    {
        folders = """[{"id":"folder-0"}]""";
        await SignIn(asked => $"state={asked["state"]}&code=code-1");
        await drive.Upload(file, "a.zip", CancellationToken.None);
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
        await SignIn(asked => $"state={asked["state"]}&code=code-1");
        await Assert.ThrowsAsync<HttpRequestException>(() => drive.Upload(file, "a.zip", CancellationToken.None));
        Assert.Equal(signedIn, drive.SignedIn);
    }
}
