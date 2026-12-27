using System;
using System.Collections.Generic;
using System.Linq;
using HarmonyLib;
using RimWorld;
using UnityEngine;
using Verse;
using static TellTheModder.ReportUi;

namespace TellTheModder;

/// <summary>Asks which mod the report is about. Mods with errors in the log come first.</summary>
internal sealed class ReportPicker : Window
{
    private static Vector2 scroll;
    private static List<(ReportMod Mod, int Errors)> rows = [];
    private static int drawn = -1;
    private static readonly QuickSearchWidget Search = new();

    internal ReportPicker()
    {
        doCloseX = forcePause = absorbInputAroundWindow = true;
        drawn = -1;
        Search.Reset();
    }

    public override Vector2 InitialSize => new(Math.Min(620f, UI.screenWidth - 20f), Math.Min(500f, UI.screenHeight - 20f));

    internal static void Open()
    {
        if (ReportMods.All.Count == 1) ReportWindow.Open(ReportMods.All[0]);
        else Find.WindowStack.Add(new ReportPicker());
    }

    public override void DoWindowContents(Rect inRect)
    {
        Label(new Rect(0, 0, inRect.width - 30, 34), Tr("Choose"), Paper, GameFont.Medium);
        DrawList(new Rect(0, 42, inRect.width, inRect.height - 42));
    }

    internal static void DrawList(Rect r)
    {
        const float height = 44;
        // With hundreds of mods this takes a moment, so it runs once each time the list opens.
        if (drawn < 0 || Time.frameCount - drawn > 5) rows = [.. ReportMods.All.Select(mod => (mod, mod.Errors().Count())).OrderByDescending(row => row.Item2)];
        drawn = Time.frameCount;
        if (rows.Count == 0)
        {
            Label(new Rect(r.x, r.y, r.width, 60), Tr("NoMods"), Paper, GameFont.Small, TextAnchor.UpperLeft, true);
            return;
        }
        Search.OnGUI(new Rect(r.x, r.y, Math.Min(300, r.width), 24));
        r.yMin += 32;
        var shown = rows.Where(row => !Search.filter.Active || Search.filter.Matches(row.Mod.Name)).ToList();
        Search.noResultsMatched = shown.Count == 0;
        var view = new Rect(0, 0, r.width - 20, shown.Count * (height + 6));
        Widgets.BeginScrollView(r, ref scroll, view);
        float y = 0;
        ReportMod chosen = null;
        foreach (var (mod, errors) in shown)
        {
            // Rows outside the window cost time and show nothing.
            if (y + height < scroll.y || y > scroll.y + r.height)
            {
                y += height + 6;
                continue;
            }
            var row = new Rect(0, y, view.width, height);
            Box(row, Mouse.IsOver(row) ? Hover : Slate);
            Label(new Rect(12, y, row.width * .65f - 12, height), mod.Name, Paper);
            if (errors > 0) Label(new Rect(row.width * .65f, y, row.width * .35f - 12, height), Tr("Errors", errors), Amber, GameFont.Small, TextAnchor.MiddleRight);
            if (Widgets.ButtonInvisible(row)) chosen = mod;
            y += height + 6;
        }
        Widgets.EndScrollView();
        if (chosen == null) return;
        Find.WindowStack.TryRemove(typeof(ReportPicker), false);
        ReportWindow.Open(chosen);
    }

    /// <summary>Adds a line below "Options" in the main menu and in the menu of a running game.</summary>
    [HarmonyPatch(typeof(OptionListingUtility), nameof(OptionListingUtility.DrawOptionListing))]
    private static class Menu
    {
        private static void Prefix(List<ListableOption> optList)
        {
            if (ReportMods.All.Count == 0) return;
            string options = "Options".Translate();
            int place = optList.FindIndex(option => option.label == options);
            if (place >= 0) optList.Insert(place + 1, new ListableOption(Tr("Title"), Open));
        }
    }
}
