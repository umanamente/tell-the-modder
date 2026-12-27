using System;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;

namespace TellTheModder;

/// <summary>Puts the files into one folder in the Google Drive of the player. The mod can see only files that it made itself.</summary>
internal sealed class GoogleDrive(string clientId, string clientSecret, string signIn = "https://accounts.google.com/o/oauth2/v2/auth",
    string token = "https://oauth2.googleapis.com/token", string api = "https://www.googleapis.com") : BrowserStorage("Google Drive", clientId, clientSecret, signIn, token)
{
    private const string FolderName = "Tell the Modder", FolderType = "application/vnd.google-apps.folder";

    protected override string Scope => "https://www.googleapis.com/auth/drive.file";

    internal override async Task<string> Upload(string path, string name, bool share, CancellationToken cancel)
    {
        string folder = await Folder(cancel).ConfigureAwait(false);
        // Google takes files above 5 MB only in two steps.
        string place;
        using (var start = await Send(HttpMethod.Post, api + "/upload/drive/v3/files?uploadType=resumable&fields=id", Json(new { name, parents = new[] { folder } }), cancel).ConfigureAwait(false))
            place = start.Headers.Location?.ToString() ?? throw new InvalidOperationException("Google Drive gave no address for the file");
        using var file = new StreamContent(File.OpenRead(path));
        file.Headers.ContentType = new MediaTypeHeaderValue("application/zip");
        string id = (await Ask(HttpMethod.Put, place, file, cancel).ConfigureAwait(false)).GetProperty("id").GetString();
        if (share)
        {
            using var shared = await Send(HttpMethod.Post, $"{api}/drive/v3/files/{id}/permissions", Json(new { role = "reader", type = "anyone" }), cancel).ConfigureAwait(false);
        }
        return $"https://drive.google.com/file/d/{id}/view";
    }

    private async Task<string> Folder(CancellationToken cancel)
    {
        string query = Uri.EscapeDataString($"name = '{FolderName}' and mimeType = '{FolderType}' and trashed = false");
        var found = await Ask(HttpMethod.Get, $"{api}/drive/v3/files?q={query}&fields=files(id)", null, cancel).ConfigureAwait(false);
        if (found.GetProperty("files").EnumerateArray().FirstOrDefault() is { ValueKind: JsonValueKind.Object } first) return first.GetProperty("id").GetString();
        var made = await Ask(HttpMethod.Post, api + "/drive/v3/files?fields=id", Json(new { name = FolderName, mimeType = FolderType }), cancel).ConfigureAwait(false);
        return made.GetProperty("id").GetString();
    }
}
