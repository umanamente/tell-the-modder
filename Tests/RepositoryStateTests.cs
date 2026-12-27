using System;
using System.Net;
using System.Text;
using System.Threading.Tasks;
using Xunit;

namespace TellTheModder.Tests;

public sealed class RepositoryStateTests
{
    private static readonly DateTime Now = new(2026, 12, 27, 0, 0, 0, DateTimeKind.Utc);

    [Theory]
    [InlineData("2022-09-18", 58, false, true)]
    [InlineData("2025-06-26", 5, false, true)]
    [InlineData("2025-06-28", 58, false, false)]   // not quiet for long enough
    [InlineData("2019-01-01", 4, false, false)]    // a finished mod
    [InlineData("0001-01-01", 58, true, false)]    // closed is said in other words
    public void Finds_an_abandoned_page(string commit, int open, bool closed, bool expected) =>
        Assert.Equal(expected, new RepositoryState(DateTime.Parse(commit), open, closed).Abandoned(Now));

    [Fact]
    public async Task Reads_the_answers_of_GitHub()
    {
        using var server = new HttpListener();
        string address = "http://127.0.0.1:" + FreePort();
        server.Prefixes.Add(address + "/");
        server.Start();
        int calls = 0;
        _ = Task.Run(async () =>
        {
            for (; ; )
            {
                var context = await server.GetContextAsync();
                calls++;
                var (status, json) = context.Request.Url.PathAndQuery switch
                {
                    "/repos/a/open" => (200, """{"open_issues_count":7,"archived":false,"has_issues":true,"pushed_at":"2026-12-21T00:00:00Z"}"""),
                    "/repos/a/open/commits?per_page=1" => (200, """[{"commit":{"committer":{"date":"2022-09-18T10:00:00Z"}}}]"""),
                    "/repos/a/archived" => (200, """{"open_issues_count":7,"archived":true,"has_issues":true}"""),
                    "/repos/a/busy" => (403, "{}"),
                    _ => (404, "{}")
                };
                context.Response.StatusCode = status;
                context.Response.Close(Encoding.UTF8.GetBytes(json), false);
            }
        });
        string before = RepositoryState.Api;
        RepositoryState.Api = address;
        try
        {
            Assert.Equal(new RepositoryState(new DateTime(2022, 9, 18, 10, 0, 0, DateTimeKind.Utc), 7, false), await RepositoryState.Of("a/open"));
            Assert.Equal(2, calls);
            Assert.NotNull(await RepositoryState.Of("A/Open"));
            Assert.Equal(2, calls);
            Assert.True((await RepositoryState.Of("a/archived")).Closed);
            Assert.True((await RepositoryState.Of("a/gone")).Closed);
            Assert.Null(await RepositoryState.Of("a/busy"));
        }
        finally { RepositoryState.Api = before; }
    }

    private static int FreePort()
    {
        var probe = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 0);
        probe.Start();
        int port = ((IPEndPoint)probe.LocalEndpoint).Port;
        probe.Stop();
        return port;
    }
}
