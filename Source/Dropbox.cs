using System.IO;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;

namespace TellTheModder;

/// <summary>Puts the files into the folder that Dropbox keeps for this app. The mod can see nothing else there.</summary>
internal sealed class Dropbox(string clientId, string signIn = "https://www.dropbox.com/oauth2/authorize",
    string api = "https://api.dropboxapi.com", string content = "https://content.dropboxapi.com") : BrowserStorage("Dropbox", clientId, "", signIn, api + "/oauth2/token")
{
    // Dropbox returns only to addresses from the settings of the app, see Docs/Storages.md.
    protected override int[] Ports => [47811, 47812, 47813];
    protected override string Scope => "files.content.write sharing.write";

    internal override async Task<string> Upload(string path, string name, bool share, CancellationToken cancel)
    {
        using var file = new StreamContent(File.OpenRead(path));
        file.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
        var sent = await Ask(HttpMethod.Post, content + "/2/files/upload", file, cancel, ("Dropbox-API-Arg", JsonSerializer.Serialize(new { path = "/" + name, autorename = true }))).ConfigureAwait(false);
        if (!share) return "https://www.dropbox.com/home";
        var shared = await Ask(HttpMethod.Post, api + "/2/sharing/create_shared_link_with_settings",
            Json(new { path = sent.GetProperty("path_lower").GetString(), settings = new { audience = "public", access = "viewer" } }), cancel).ConfigureAwait(false);
        return shared.GetProperty("url").GetString();
    }
}
