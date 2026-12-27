using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using RimWorld;
using Steamworks;
using UnityEngine;
using Verse;
using Verse.Steam;
using static TellTheModder.ReportUi;

namespace TellTheModder;

internal sealed class ReportWindow : Window
{
    private enum State { Writing, Working, Sent, Saved, Failed }
    internal const int MaxText = 4000;
    private const int MaxPictureWidth = 1920;
    // The first frames stay empty, so the picture shows the colony and not this window.
    private const int PictureFrame = 2, FirstFrame = 5;

    private readonly ReportMod mod;
    private readonly CancellationTokenSource cancel = new();
    private readonly string pictureFile;
    private readonly string steamName = SteamManager.Initialized ? SteamFriends.GetPersonaName() : null;
    private readonly FileInfo save = ReportData.LastSave;
    private readonly bool hasError;
    private readonly bool inColony = Current.ProgramState == ProgramState.Playing;
    private int frame;
    private State state;
    private string what = "", contact = "", message = "";
    private bool withPicture, withSteam, withUpload;
    // The player keeps the save, unless a second box gives it to the author. The first choice holds until the game closes.
    private static bool keepSave = true;
    private bool sendSave;
    private static Storage saveStorage;
    /// <summary>The save goes to the player after the report, so a trouble there cannot stop the report.</summary>
    private Task saving;
    private string saveLink;
    // The next report starts with the same storage.
    private static Storage storage;
    private readonly Task<ReportServer.Health> server;
    private readonly Task<Secrets> secrets;
    /// <summary>What GitHub says about a page that the author did not name, or null.</summary>
    private readonly Task<RepositoryState> repository;
    /// <summary>The page that waits for a permission in the browser, or null.</summary>
    private volatile SignInPage page;
    private volatile string asking;
    private SignInPage shown;
    private Task<Action> work;
    // After a failure the player can also take another way.
    private bool failed;

    private sealed class UploadException(Exception inner, string storage) : Exception(inner.Message, inner) { internal string Storage => storage; }

    internal ReportWindow(ReportMod mod)
    {
        this.mod = mod;
        pictureFile = Path.Combine(mod.Folder, "screen.png");
        hasError = mod.Errors().Any();
        var token = cancel.Token;
        storage ??= Storage.All.Count > 0 ? Storage.All[0] : null;
        saveStorage ??= SaveStorages.FirstOrDefault();
        server = Task.Run(() => ReportServer.Ask(mod, token));
        // Hundreds of files. They are ready long before the player has written the report.
        string settings = GenFilePaths.ConfigFolderPath;
        secrets = Task.Run(() => ReportData.FindSecrets(settings));
        repository = mod.Config.Guessed is { } guessed ? RepositoryState.Of(guessed) : null;
        withPicture = inColony;
        frame = inColony ? 0 : FirstFrame;
        doCloseX = forcePause = absorbInputAroundWindow = true;
        // Enter starts a new line in the text.
        closeOnAccept = false;
        Hide(frame < FirstFrame);
    }

    // A storage of texts cannot keep a file to itself.
    private static List<Storage> SaveStorages => [.. Storage.All.Where(one => !one.OnlyTexts)];

    /// <summary>Closes the settings and opens the report over the colony.</summary>
    internal static void Open(ReportMod mod)
    {
        foreach (var window in Find.WindowStack.Windows.ToList())
            if (window is Dialog_ModSettings or Dialog_Options) window.Close(false);
        if (Current.ProgramState == ProgramState.Playing) Find.MainTabsRoot.EscapeCurrentTab(false);
        Find.WindowStack.Add(new ReportWindow(mod));
    }

    public override Vector2 InitialSize => new(Math.Min(680f, UI.screenWidth - 20f), Math.Min(600f, UI.screenHeight - 20f));

    private void Hide(bool hidden) => (doWindowBackground, drawShadow, doCloseX) = (!hidden, !hidden, !hidden);

    public override void WindowUpdate()
    {
        base.WindowUpdate();
        if (frame >= FirstFrame) return;
        if (++frame == PictureFrame)
        {
            Directory.CreateDirectory(mod.Folder);
            File.Delete(pictureFile);
            ScreenCapture.CaptureScreenshot(pictureFile);
        }
        if (frame == FirstFrame) Hide(false);
    }

    public override void PostClose()
    {
        base.PostClose();
        cancel.Cancel();
        if (File.Exists(pictureFile)) File.Delete(pictureFile);
    }

    public override void DoWindowContents(Rect inRect)
    {
        if (frame < FirstFrame) return;
        if (work is { IsCompleted: true })
        {
            var done = work;
            work = null;
            if (done.IsCompletedSuccessfully) done.Result();
            else Fail(done.Exception?.InnerException);
        }
        if (page is { } asked && asked != shown)
        {
            shown = asked;
            if (asked.Code != null) GUIUtility.systemCopyBuffer = asked.Code;
            Browse(asked.Address);
        }
        Label(new Rect(0, 0, inRect.width - 30, 34), Tr("Title") + ": " + mod.Name, Paper, GameFont.Medium);
        var body = new Rect(0, 42, inRect.width, inRect.height - 42);
        if (state is State.Writing or State.Working) DrawForm(body);
        else DrawResult(body);
    }

    private void DrawForm(Rect r)
    {
        const float row = 28, buttons = 40;
        bool busy = state == State.Working;
        float y = r.y;
        Label(new Rect(r.x, y, r.width, 24), Tr("What"), Paper);
        y += 26;
        // The address and the profile only go to the author. The other ways are public.
        bool direct = mod.Config.Direct != null, other = failed || server.IsCompleted && !(server is { IsCompletedSuccessfully: true, Result.Accepts: true });
        bool upload = other && storage != null && (mod.Config.Issues != null || mod.Discussions != null);
        var known = repository is { IsCompletedSuccessfully: true } ? repository.Result : null;
        string doubt = Doubt(known);
        bool keeps = save != null && saveStorage != null;
        const float warning = 60, about = 36;
        float below = (direct ? 34 + row + buttons + 8 : 0) + row * (upload ? 3 : 2) + (keeps && keepSave ? row + about : 0) + 80 + (doubt.Length > 0 ? warning : 0) + buttons + 12;
        var area = new Rect(r.x, y, r.width, Math.Max(60, r.yMax - y - below));
        string typed = Widgets.TextArea(area, what, busy);
        if (!busy) what = typed.Length > MaxText ? typed[..MaxText] : typed;
        y = area.yMax + 6;
        if (direct)
        {
            Label(new Rect(r.x, y, r.width * .5f, 28), Tr("Contact"), Dim);
            string name = Widgets.TextField(new Rect(r.x + r.width * .5f, y, r.width * .5f, 28), contact, 100);
            if (!busy) contact = name;
            y += 34;
            if (steamName != null) Option(new Rect(r.x, y, r.width, row), Tr("Steam", steamName), ref withSteam, busy);
            y += row;
        }
        if (inColony) Option(new Rect(r.x, y, r.width, row), Tr("Picture"), ref withPicture, busy);
        y += row;
        if (keeps)
        {
            Option(new Rect(r.x, y, r.width - 138, row), Tr("Save", Path.GetFileNameWithoutExtension(save.Name)), ref keepSave, busy);
            Choose(new Rect(r.xMax - 130, y + 1, 130, row - 2), saveStorage, SaveStorages, one => (saveStorage, keepSave, saveLink) = (one, true, null), busy);
        }
        y += row;
        if (keeps && keepSave)
        {
            Option(new Rect(r.x + 32, y, r.width - 32, row), Tr("SaveSend"), ref sendSave, busy);
            Label(new Rect(r.x + 64, y + row, r.width - 64, about), Tr("SaveWarning"), sendSave ? Amber : Dim, GameFont.Tiny, TextAnchor.UpperLeft, true);
            y += row + about;
        }
        if (upload)
        {
            Option(new Rect(r.x, y, r.width - 138, row), Tr("Upload"), ref withUpload, busy);
            Choose(new Rect(r.xMax - 130, y + 1, 130, row - 2), storage, Storage.All, one => (storage, withUpload) = (one, true), busy);
            y += row;
        }
        bool waits = busy && page != null, leaves = !busy && upload && withUpload && storage.OnlyTexts && withPicture;
        Label(new Rect(r.x, y, r.width, 80), waits ? Wait() : leaves ? Tr("UploadTexts", storage.Name) : Content(), waits || leaves ? Amber : Dim, GameFont.Tiny, TextAnchor.UpperLeft, true);

        bool ready = !busy && (what.Trim().Length > 0 || hasError);
        y = r.yMax - buttons - (direct ? buttons + 8 : 0);
        bool accepts = server is { IsCompletedSuccessfully: true, Result.Accepts: true };
        string label = busy ? "Working" : !server.IsCompleted ? "Checking" : accepts ? "Send" : "Unavailable";
        // A mod without a server or a webhook has only the other ways, so it shows no button that never works.
        if (direct)
        {
            if (Button(new Rect(r.x, y, r.width, buttons), Tr(label), ready && accepts, ready && accepts)) Start(null);
            y += buttons + 8;
        }
        if (doubt.Length > 0) Label(new Rect(r.x, y - warning, r.width, warning - 6), doubt, Amber, GameFont.Tiny, TextAnchor.LowerLeft, true);
        var ways = new List<(string Label, Action<ReportData> Next)>();
        if (mod.Config.Issues != null) ways.Add(("GitHub", OpenGitHub));
        if (mod.Discussions != null) ways.Add(("Discussions", OpenDiscussions));
        ways.Add(("Files", ShowFiles));
        float width = (r.width - 8 * (ways.Count - 1)) / ways.Count;
        for (int i = 0; i < ways.Count; i++)
        {
            bool file = ways[i].Label == "Files", hub = ways[i].Label == "GitHub";
            string name = ways[i].Label == "Discussions" && mod.Site != null ? Tr("Page", mod.Site) : Tr(ways[i].Label);
            // A long name of a site matters more than the words around it.
            if (name.Contains(mod.Site ?? "/") && Text.CalcSize(name).x > width - 12) name = mod.Site;
            var place = new Rect(r.x + (width + 8) * i, y, width, buttons);
            if (hub && mod.Config.Guessed != null) TooltipHandler.TipRegion(place, "github.com/" + mod.Config.Guessed + (known is { Closed: false } ? "\n" + Activity(known) : ""));
            if (hub && doubt.Length > 0 ? DoubtfulButton(place, Tr("GitHub"), ready && known is not { Closed: true })
                : Button(place, name, !file && ready && other, file ? !busy : ready)) Start(ways[i].Next);
        }
    }

    /// <summary>Why a report on GitHub may reach nobody, or an empty text.</summary>
    private string Doubt(RepositoryState known)
    {
        if (mod.Config.Guessed == null) return "";
        if (known is { Closed: true }) return Tr("GitHubClosed");
        var reasons = new List<string>();
        if (!mod.Config.Sure) reasons.Add(Tr("GitHubUnsure"));
        if (known != null && known.Abandoned(DateTime.UtcNow)) reasons.Add(Tr("GitHubAbandoned") + " " + Activity(known));
        return string.Join(" ", reasons);
    }

    private static string Activity(RepositoryState known) => Tr("GitHubState", known.LastCommit.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), known.Open);

    private string Wait() => page is { Code: { } code } ? Tr("UploadCode", asking, code) : Tr("UploadWait", asking);

    private static void Choose(Rect r, Storage now, IReadOnlyList<Storage> all, Action<Storage> take, bool busy)
    {
        if (Button(r, now.Name + (all.Count > 1 ? " ▾" : ""), false, !busy && all.Count > 1))
            Find.WindowStack.Add(new FloatMenu(all.Select(one => new FloatMenuOption(one.Name, () => take(one))).ToList()));
    }

    // The player must know who receives the log before pressing the button.
    private string Content() => (mod.Config.Direct == null ? "" : Tr("SentTo", mod.Name, new Uri(mod.Config.Direct).Host) + " ") + Tr("Content");

    private static void Option(Rect r, string label, ref bool value, bool busy)
    {
        if (Check(new Rect(r.x, r.y + 3, 22, 22), value) && !busy) value = !value;
        Label(new Rect(r.x + 32, r.y, r.width - 32, r.height), label, Paper);
        if (!busy && Widgets.ButtonInvisible(new Rect(r.x + 32, r.y, r.width - 32, r.height))) value = !value;
    }

    private void DrawResult(Rect r)
    {
        const float note = 60;
        Label(new Rect(r.x, r.y + 20, r.width, r.height - 140 - (saving == null ? 0 : note)), message, state == State.Failed ? Amber : Paper, GameFont.Small, TextAnchor.UpperLeft, true);
        const float height = 40;
        float half = (r.width - 8) / 2;
        if (saving != null)
        {
            bool waits = page != null, lost = saving.IsCompleted && !saving.IsCompletedSuccessfully;
            Label(new Rect(r.x, r.yMax - height - 8 - note, r.width, note), waits ? Wait() : Tr(lost ? "SaveFailed" : saving.IsCompleted ? "SaveKept" : "SaveKeeping", saveStorage.Name),
                waits || lost ? Amber : Dim, GameFont.Tiny, TextAnchor.LowerLeft, true);
        }
        if (state == State.Failed)
        {
            if (Button(new Rect(r.x, r.yMax - height * 2 - 8, half, height), Tr("Again"), true)) state = State.Writing;
            if (mod.Config.Issues != null && Button(new Rect(r.x + half + 8, r.yMax - height * 2 - 8, half, height), Tr("GitHub"))) Start(OpenGitHub);
        }
        if (Button(new Rect(r.x, r.yMax - height, r.width, height), "CloseButton".Translate(), state != State.Failed)) Close();
    }

    /// <summary>Collects the report now and packs it in the background. Then runs the next step here, or sends the report if there is none.</summary>
    private void Start(Action<ReportData> next)
    {
        var data = ReportData.Collect(mod, what, contact, withSteam, withPicture ? Picture() : null, secrets.GetAwaiter().GetResult());
        state = State.Working;
        var token = cancel.Token;
        var target = withUpload && (next == OpenGitHub || next == OpenDiscussions) ? storage : null;
        var keeper = save != null && keepSave ? saveStorage : null;
        bool sends = keeper != null && sendSave;
        string back = Tr("UploadDone");
        work = Task.Run(async () =>
        {
            // The report has the link of the save. A second try does not upload the save again.
            if (sends) data.SaveLink = saveLink ??= await UploadSave(data, keeper, true, back, token).ConfigureAwait(false);
            data.Pack();
            if (target != null)
            {
                await SignIn(target, back, token).ConfigureAwait(false);
                try { data.Link = await target.Upload(mod.Archive, FileName(""), true, token).ConfigureAwait(false); }
                catch (Exception e) when (!token.IsCancellationRequested) { throw new UploadException(e, target.Name); }
            }
            var after = await Deliver(data, next, token).ConfigureAwait(false);
            return (Action)(() =>
            {
                after();
                if (keeper != null && !sends) saving = Task.Run(() => UploadSave(data, keeper, false, back, token));
            });
        }, token);
    }

    private string FileName(string part) => $"{mod.Id}{part} {DateTime.Now:yyyy-MM-dd HH-mm}.zip";

    private async Task SignIn(Storage target, string done, CancellationToken token)
    {
        if (target.SignedIn) return;
        asking = target.Name;
        try { await target.SignIn(asked => page = asked, done, token).ConfigureAwait(false); }
        catch (Exception e) when (!token.IsCancellationRequested) { throw new UploadException(e, target.Name); }
        finally { page = null; }
    }

    private async Task<string> UploadSave(ReportData data, Storage target, bool share, string done, CancellationToken token)
    {
        await SignIn(target, done, token).ConfigureAwait(false);
        try
        {
            data.PackSave(save.FullName);
            // After the permission the player may close the window, and the own copy still arrives.
            return await target.Upload(mod.SaveArchive, FileName(" save"), share, share ? token : CancellationToken.None).ConfigureAwait(false);
        }
        catch (Exception e) when (!token.IsCancellationRequested) { throw new UploadException(e, target.Name); }
        finally { File.Delete(mod.SaveArchive); }
    }

    /// <summary>Sends the report, or returns the step that opens another way.</summary>
    private async Task<Action> Deliver(ReportData data, Action<ReportData> next, CancellationToken token)
    {
        if (next != null) return () => next(data);
        if (mod.Config.Server == null)
        {
            bool files = await ReportServer.SendToWebhook(data, token).ConfigureAwait(false);
            return () => Finish(State.Sent, Tr("SentAlone") + Missing(files));
        }
        var receipt = await ReportServer.Send(data, token).ConfigureAwait(false);
        return () =>
        {
            ReportInbox.Add(mod, receipt.Id, receipt.Key);
            Finish(State.Sent, Tr("Sent", receipt.Id) + "\n\n" + Tr("SentHint") + Missing(receipt.Files));
        };
    }

    private static string Missing(bool files) => files ? "" : "\n\n" + Tr("NoFiles");

    private void Finish(State result, string text) => (state, message) = (result, text);

    private void Fail(Exception e)
    {
        failed = true;
        Finish(State.Failed, Tr(e switch
        {
            ReportServer.LimitException => "Limit",
            UploadException => "UploadFailed",
            IOException or UnauthorizedAccessException => "NotCreated",
            _ => "Failed"
        }, (e as UploadException)?.Storage));
        if (e != null) Log.Message($"{ReportMods.Prefix}The report was not finished. {e.GetType().Name}: {e.Message}");
    }

    private void OpenGitHub(ReportData data)
    {
        if (data.Link == null) Browse(mod.Folder);
        Browse(ReportText.IssueAddress(mod.Config.Issues, Path.GetFileName(mod.Archive), data.What, data.Facts, data.FirstError, data.Link, data.SaveLink));
        Finish(State.Saved, data.Link == null ? Tr("GitHubSteps", Path.GetFileName(mod.Archive)) : Tr("GitHubLinked"));
    }

    private void OpenDiscussions(ReportData data)
    {
        GUIUtility.systemCopyBuffer = ReportText.Discussion(data.What, data.Facts, data.FirstError, data.Link, mod.Site == null, data.SaveLink);
        if (mod.Site == null) SteamUtility.OpenUrl(mod.Discussions);
        else Browse(mod.Discussions);
        Finish(State.Saved, mod.Site != null ? Tr("PageSteps", mod.Site) : Tr(data.Link == null ? "DiscussionSteps" : "DiscussionLinked"));
    }

    private void ShowFiles(ReportData data)
    {
        Browse(mod.Folder);
        Finish(State.Saved, Tr("FileSaved", mod.Archive));
    }

    private byte[] Picture()
    {
        if (!File.Exists(pictureFile)) return null;
        var full = new Texture2D(2, 2, TextureFormat.RGBA32, false);
        RenderTexture small = null;
        Texture2D result = null;
        var active = RenderTexture.active;
        try
        {
            if (!full.LoadImage(File.ReadAllBytes(pictureFile))) return null;
            if (full.width <= MaxPictureWidth) return full.EncodeToJPG(85);
            int height = full.height * MaxPictureWidth / full.width;
            small = RenderTexture.GetTemporary(MaxPictureWidth, height, 0);
            UnityEngine.Graphics.Blit(full, small);
            RenderTexture.active = small;
            result = new Texture2D(MaxPictureWidth, height, TextureFormat.RGB24, false);
            result.ReadPixels(new Rect(0, 0, MaxPictureWidth, height), 0, 0);
            result.Apply();
            return result.EncodeToJPG(85);
        }
        catch (Exception e)
        {
            Log.Warning($"{ReportMods.Prefix}The report has no picture. {e.Message}");
            return null;
        }
        finally
        {
            RenderTexture.active = active;
            if (small != null) RenderTexture.ReleaseTemporary(small);
            UnityEngine.Object.Destroy(full);
            if (result != null) UnityEngine.Object.Destroy(result);
        }
    }
}
