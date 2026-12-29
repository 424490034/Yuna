// Actions use retained UIA references only after snapshot and window validation.
using System.Globalization;
using System.Text.Json;
using System.Windows.Automation;
using System.Windows.Automation.Text;
using DeepSeek.Cua.Protocol;

namespace DeepSeek.Cua.Windows;

internal static class AccessibilityActions
{
    private static T Pattern<T>(AutomationElement element, AutomationPattern pattern, RequestContext context) where T : BasePattern
    {
        object? value = null;
        if (!context.Ax(() => element.TryGetCurrentPattern(pattern, out value)))
            throw new NativeFailure("UNSUPPORTED", "The control does not expose this accessibility action");
        return (T)value!;
    }

    internal static string[] Actions(ElementReference reference, RequestContext context)
    {
        var supported = context.Ax(reference.Element.GetSupportedPatterns).ToHashSet();
        return PatternActions.Names(pattern => supported.Contains(pattern.Pattern));
    }

    /// <summary>Whether the control accepts focused keyboard text; only these need click focus confirmation.</summary>
    internal static bool IsEditable(ElementReference reference, RequestContext context)
    {
        var type = context.Ax(() => reference.Element.Current.ControlType);
        return type == ControlType.Edit || type == ControlType.Document;
    }

    /// <summary>Refuse a click that did not leave Windows keyboard focus on the intended editable control.</summary>
    internal static void RequireKeyboardFocus(ElementReference reference, RequestContext context)
    {
        var focused = context.Ax(() => reference.Element.GetCurrentPropertyValue(AutomationElement.HasKeyboardFocusProperty, true) is true);
        if (focused) return;
        throw new NativeFailure("FOCUS_NOT_CONFIRMED",
            "The editable control did not receive keyboard focus after the click. The click may have had other effects, but do not send text, keys, or paste: Windows would deliver them to another control. Read fresh state, use setValue with read-back confirmation, or retry with useSystemInput after activating the application.");
    }

    /// <summary>Validates an accessibility action and its argument, and returns the step that performs it.</summary>
    internal static Action ResolvePerform(ElementReference reference, string action, JsonElement? argument, RequestContext context)
    {
        var operation = PatternActions.Resolve(action, argument);
        var pattern = Pattern<BasePattern>(reference.Element, operation.Pattern, context);
        return () =>
        {
            try { context.Ax(() => { operation.Invoke(pattern); return true; }); }
            catch (ArgumentException)
            {
                throw new NativeFailure("INVALID_ARGUMENT", $"The control rejected the argument for {action}; check its accepted values before retrying");
            }
            catch (InvalidOperationException error) when (error is not ElementNotEnabledException)
            {
                throw new NativeFailure("UNSUPPORTED", $"The control could not complete {action} in its current state; read fresh state before further input");
            }
        };
    }

    /// <summary>Returns the step that performs the element's default action: invoke, else select, else toggle; null
    /// when the element supports none of them.</summary>
    internal static Action? ResolveInvoke(ElementReference reference, RequestContext context)
    {
        object? pattern = null;
        var element = reference.Element;
        if (context.Ax(() => element.TryGetCurrentPattern(InvokePattern.Pattern, out pattern)))
            return () => context.Ax(() => { ((InvokePattern)pattern!).Invoke(); return true; });
        if (context.Ax(() => element.TryGetCurrentPattern(SelectionItemPattern.Pattern, out pattern)))
            return () => context.Ax(() => { ((SelectionItemPattern)pattern!).Select(); return true; });
        if (context.Ax(() => element.TryGetCurrentPattern(TogglePattern.Pattern, out pattern)))
            return () => context.Ax(() => { ((TogglePattern)pattern!).Toggle(); return true; });
        return null;
    }

    /// <summary>Validates a value against the element's value or range pattern, and returns the step that sets it.</summary>
    internal static Action ResolveSetValue(ElementReference reference, JsonElement value, RequestContext context)
    {
        if (value.ValueKind is not (JsonValueKind.String or JsonValueKind.Number)
            || value.ValueKind == JsonValueKind.Number && (!value.TryGetDouble(out var numeric) || !double.IsFinite(numeric)))
            throw new NativeFailure("INVALID_ARGUMENT", "The value must be a string or a finite number");
        object? pattern = null;
        if (context.Ax(() => reference.Element.TryGetCurrentPattern(ValuePattern.Pattern, out pattern)))
        {
            var setter = (ValuePattern)pattern!;
            if (context.Ax(() => setter.Current.IsReadOnly)) throw new NativeFailure("UNSUPPORTED", "The control value is read-only");
            var password = context.Ax(() => reference.Element.GetCurrentPropertyValue(AutomationElement.IsPasswordProperty, true) is true);
            var text = value.ValueKind == JsonValueKind.String
                ? value.GetString()! : value.GetDouble().ToString("G", CultureInfo.InvariantCulture);
            return () =>
            {
                context.Ax(() => { setter.SetValue(text); return true; });
                string? actual = null;
                for (var attempt = 0; attempt < 5; attempt++)
                {
                    context.Check();
                    try { actual = context.Ax(() => setter.Current.Value); }
                    catch (Exception error) when (error is not NativeFailure and not OperationCanceledException) { actual = null; }
                    if (password)
                    {
                        if (!string.IsNullOrEmpty(actual) || text.Length == 0 && actual is not null) return;
                        if (text.Length > 0 && NativeTextLength(reference, context) > 0) return;
                    }
                    else if (string.Equals(actual, text, StringComparison.Ordinal)) return;
                    if (attempt < 4) Thread.Sleep(30);
                }
                throw new NativeFailure("VALUE_NOT_CONFIRMED", password
                    ? "The protected control did not report a non-empty value after writing. Do not assume the secret was stored; read fresh state or use another input route."
                    : "The control did not read back the requested value after writing. Read fresh state before retrying; the attempted write may or may not have taken effect.");
            };
        }
        var number = double.NaN;
        if (value.ValueKind == JsonValueKind.Number) { if (!value.TryGetDouble(out number)) number = double.NaN; }
        else if (!double.TryParse(value.GetString(), NumberStyles.Float, CultureInfo.InvariantCulture, out number)) number = double.NaN;
        if (!double.IsFinite(number)) throw new NativeFailure("INVALID_ARGUMENT", "This control requires a finite numeric value");
        var range = Pattern<RangeValuePattern>(reference.Element, RangeValuePattern.Pattern, context);
        var current = context.Ax(() => range.Current);
        if (current.IsReadOnly || number < current.Minimum || number > current.Maximum)
            throw new NativeFailure("UNSUPPORTED", "The control cannot accept this value");
        return () =>
        {
            context.Ax(() => { range.SetValue(number); return true; });
            var actual = context.Ax(() => range.Current.Value);
            if (double.IsFinite(actual) && Math.Abs(actual - number) <= 1e-9 * Math.Max(1d, Math.Abs(number))) return;
            throw new NativeFailure("VALUE_NOT_CONFIRMED", "The numeric control did not read back the requested value after writing. Read fresh state before retrying.");
        };
    }

    /// <summary>Read only the length of a protected native Edit value when its UIA provider hides the text.</summary>
    private static int? NativeTextLength(ElementReference reference, RequestContext context)
    {
        try
        {
            var handle = context.Ax(() => reference.Element.Current.NativeWindowHandle);
            if (handle == 0) return null;
            var returned = Win32.SendMessageTimeout((nint)handle, Win32.WM_GETTEXTLENGTH, 0, 0, Win32.SMTO_ABORTIFHUNG, 500, out var length);
            return returned == 0 || length > (nuint)int.MaxValue ? null : (int)length;
        }
        catch (Exception error) when (error is not NativeFailure and not OperationCanceledException)
        {
            return null;
        }
    }

    /// <summary>Finds the requested text and changes nothing; the returned step selects it.</summary>
    internal static Action ResolveSelectText(ElementReference reference, string text, string? prefix, string? suffix,
        string selectionType, RequestContext context)
    {
        var pattern = Pattern<TextPattern>(reference.Element, TextPattern.Pattern, context);
        if (context.Ax(() => pattern.SupportedTextSelection) == SupportedTextSelection.None)
            throw new NativeFailure("UNSUPPORTED", "The control does not support text selection");
        var document = context.Ax(() => pattern.DocumentRange);
        var value = context.Ax(() => document.GetText(context.Config.MaxResponseBytes));
        var expected = TextSelection.Find(value, text, prefix, suffix);
        var search = context.Ax(document.Clone);
        TextPatternRange? selected = null;
        while (true)
        {
            context.Check();
            var found = context.Ax(() => search.FindText(text, false, false));
            if (found is null) break;
            var before = context.Ax(document.Clone);
            context.Ax(() => { before.MoveEndpointByRange(TextPatternRangeEndpoint.End, found, TextPatternRangeEndpoint.Start); return true; });
            if (context.Ax(() => before.GetText(context.Config.MaxResponseBytes)).Length == expected.Start) { selected = found; break; }
            var oldStart = context.Ax(search.Clone);
            context.Ax(() => { search.MoveEndpointByRange(TextPatternRangeEndpoint.Start, found, TextPatternRangeEndpoint.Start);
                search.MoveEndpointByUnit(TextPatternRangeEndpoint.Start, TextUnit.Character, 1); return true; });
            if (context.Ax(() => search.CompareEndpoints(TextPatternRangeEndpoint.Start, oldStart, TextPatternRangeEndpoint.Start)) <= 0) break;
        }
        if (selected is null || context.Ax(() => selected.GetText(context.Config.MaxResponseBytes)) != text)
            throw new NativeFailure("SELECTION_CHANGED", "The control text changed; read fresh state before selecting");
        if (selectionType == "cursor_before")
            context.Ax(() => { selected.MoveEndpointByRange(TextPatternRangeEndpoint.End, selected, TextPatternRangeEndpoint.Start); return true; });
        else if (selectionType == "cursor_after")
            context.Ax(() => { selected.MoveEndpointByRange(TextPatternRangeEndpoint.Start, selected, TextPatternRangeEndpoint.End); return true; });
        return () =>
        {
            context.Ax(() => { selected.Select(); return true; });
            var actual = context.Ax(pattern.GetSelection);
            if (actual.Length != 1 || context.Ax(() => actual[0].CompareEndpoints(TextPatternRangeEndpoint.Start, selected, TextPatternRangeEndpoint.Start)) != 0
                || context.Ax(() => actual[0].CompareEndpoints(TextPatternRangeEndpoint.End, selected, TextPatternRangeEndpoint.End)) != 0)
                throw new NativeFailure("SELECTION_CHANGED", "The control did not retain the requested selection; read fresh state");
        };
    }
}
