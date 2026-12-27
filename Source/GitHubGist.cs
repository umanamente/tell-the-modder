using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net.Http;
using System.Threading;
using System.Threading.Tasks;

namespace TellTheModder;

/// <summary>Puts the texts of a report into a secret gist: only people with the link find it.</summary>
internal sealed class GitHubGist(string clientId, string site = "https://github.com", string api = "https://api.github.com") : Storage("GitHub")
{
    internal override bool OnlyTexts => true;

    // GitHub wants a secret for an answer to this computer, but none for a code that the player types.
    internal override async Task SignIn(Action<SignInPage> show, string done, CancellationToken cancel)
    {
        var asked = await Post("/login/device/code", new() { ["client_id"] = clientId, ["scope"] = "gist" }, cancel).ConfigureAwait(false);
        show(new SignInPage(asked.GetProperty("verification_uri").GetString(), asked.GetProperty("user_code").GetString()));
        var form = new Dictionary<string, string>
        {
            ["client_id"] = clientId, ["device_code"] = asked.GetProperty("device_code").GetString(), ["grant_type"] = "urn:ietf:params:oauth:grant-type:device_code"
        };
        int wait = asked.GetProperty("interval").GetInt32();
        for (; ; )
        {
            await Task.Delay(TimeSpan.FromSeconds(wait), cancel).ConfigureAwait(false);
            var answer = await Post("/login/oauth/access_token", form, cancel).ConfigureAwait(false);
            if (answer.TryGetProperty("access_token", out var key))
            {
                Keep(key.GetString(), answer.GetProperty("expires_in").GetInt32());
                return;
            }
            string error = answer.GetProperty("error").GetString();
            if (error == "slow_down") wait = answer.TryGetProperty("interval", out var longer) ? longer.GetInt32() : wait + 5;
            // An expired code ends the wait here too.
            else if (error != "authorization_pending") throw new InvalidOperationException("GitHub was not allowed: " + error);
        }
    }

    private async Task<System.Text.Json.JsonElement> Post(string path, Dictionary<string, string> form, CancellationToken cancel)
    {
        using var content = new FormUrlEncodedContent(form);
        return await Ask(HttpMethod.Post, site + path, content, cancel).ConfigureAwait(false);
    }

    internal override async Task<string> Upload(string path, string name, bool share, CancellationToken cancel)
    {
        // Whoever knows the address of a gist can open it.
        if (!share) throw new NotSupportedException("A gist cannot be private");
        var files = new Dictionary<string, object>();
        using (var zip = ZipFile.OpenRead(path))
        {
            foreach (var entry in zip.Entries.Where(entry => Path.GetExtension(entry.FullName) is ".txt" or ".log" or ".xml"))
            {
                using var reader = new StreamReader(entry.Open());
                string text = await reader.ReadToEndAsync(cancel).ConfigureAwait(false);
                // A gist has no folders and no empty files.
                if (!string.IsNullOrWhiteSpace(text)) files[entry.FullName.Replace('/', '-')] = new { content = text };
            }
        }
        var gist = await Ask(HttpMethod.Post, api + "/gists", Json(new Dictionary<string, object> { ["description"] = Path.GetFileNameWithoutExtension(name), ["public"] = false, ["files"] = files }), cancel).ConfigureAwait(false);
        return gist.GetProperty("html_url").GetString();
    }
}
