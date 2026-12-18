// Window discovery eligibility rules for visible top-level Windows surfaces.
namespace DeepSeek.Cua.Windows;

internal static class WindowEligibility
{
    internal const long ToolWindowExtendedStyle = 0x80;

    /// <summary>Whether the extended window style marks a tool window (menus, popups, palettes and utilities).</summary>
    internal static bool IsToolWindow(long extendedStyle) => (extendedStyle & ToolWindowExtendedStyle) != 0;

    /// <summary>
    /// Tool windows carry menus, popups, palettes and helper borders. Admit one while it owns the foreground
    /// root, or while it is a meaningful transient surface of the foreground application's process family
    /// (named helper dialogs and popup/menu classes), so component-process menus stay observable without
    /// exposing empty shadow borders or unrelated background utilities.
    /// </summary>
    internal static bool AdmitsToolWindow(bool foregroundRoot, bool relatedFamily, bool meaningfulSurface, bool ownedByFamily = false)
        => foregroundRoot || (relatedFamily && (meaningfulSurface || ownedByFamily));

    /// <summary>Whether a tool window has a semantic title or a popup/menu class worth exposing.</summary>
    internal static bool HasMeaningfulSurface(nint window, string className)
        => Win32.GetWindowTextLength(window) > 0
            || className.Contains("popup", System.StringComparison.OrdinalIgnoreCase)
            || className.Contains("menu", System.StringComparison.OrdinalIgnoreCase);
}
