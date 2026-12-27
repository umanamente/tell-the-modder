using System;
using UnityEngine;
using Verse;

namespace TellTheModder;

/// <summary>The few controls of the report windows.</summary>
internal static class ReportUi
{
    private static Color Tone(int rgb) => new((rgb >> 16) / 255f, ((rgb >> 8) & 255) / 255f, (rgb & 255) / 255f);
    internal static readonly Color Ink = Tone(0x10181E), Paper = Tone(0xF0F4F5), Dim = Tone(0xA0B3BD), Amber = Tone(0xEFCB83), Slate = Tone(0x21323B), Hover = Tone(0x30464F);
    private static readonly Color Panel = Tone(0x19262E), Border = Tone(0x344851), Accent = Tone(0x83DECA);

    /// <summary>Opens a page or a folder outside the game. The check inside the game replaces it.</summary>
    internal static Action<string> Browse { get; set; } = Application.OpenURL;

    internal static string Tr(string key, params NamedArgument[] args) => ("TellTheModder_" + key).Translate(args);

    internal static void Box(Rect rect, Color fill) => Widgets.DrawBoxSolidWithOutline(rect, fill, Border);

    internal static void Label(Rect rect, string text, Color color, GameFont font = GameFont.Small, TextAnchor anchor = TextAnchor.MiddleLeft, bool wrap = false)
    {
        var (oldColor, oldWrap) = (GUI.color, Text.WordWrap);
        GUI.color = color;
        using (new TextBlock(font, anchor))
        {
            Text.WordWrap = wrap;
            string shown = wrap ? text : text.Truncate(rect.width);
            Widgets.Label(rect, shown);
            if (shown != text) TooltipHandler.TipRegion(rect, text);
            Text.WordWrap = oldWrap;
        }
        GUI.color = oldColor;
    }

    internal static bool Button(Rect rect, string text, bool primary = false, bool enabled = true)
    {
        Box(rect, !enabled ? Panel : primary ? Accent : Mouse.IsOver(rect) ? Hover : Slate);
        Label(rect.ContractedBy(5f), text, !enabled ? Dim : primary ? Ink : Paper, GameFont.Small, TextAnchor.MiddleCenter);
        return enabled && Widgets.ButtonInvisible(rect);
    }

    /// <summary>A button that works, but leads to a place that may not help.</summary>
    internal static bool DoubtfulButton(Rect rect, string text, bool enabled)
    {
        Widgets.DrawBoxSolidWithOutline(rect, enabled && Mouse.IsOver(rect) ? Hover : Slate, Amber);
        var mark = new Rect(rect.x + 9, rect.center.y - 10, 20, 20);
        Widgets.DrawBoxSolid(mark, Amber);
        Label(mark, "!", Ink, GameFont.Small, TextAnchor.MiddleCenter);
        Label(new Rect(mark.xMax + 5, rect.y, rect.xMax - mark.xMax - 10, rect.height), text, enabled ? Amber : Dim, GameFont.Small, TextAnchor.MiddleCenter);
        return enabled && Widgets.ButtonInvisible(rect);
    }

    internal static bool Check(Rect rect, bool value)
    {
        Box(rect, value ? Accent : Ink);
        if (value) Label(rect, "✓", Ink, GameFont.Small, TextAnchor.MiddleCenter);
        return Widgets.ButtonInvisible(rect);
    }
}
