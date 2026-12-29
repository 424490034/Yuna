// Pure eligibility gates for the empty-notification showDiff fast path.
namespace DeepSeek.Cua.Windows;

internal static class DiffReuse
{
    internal static bool CanReuse(bool showDiff, bool batchEmpty, bool baselineComplete,
        string? baselineRootRuntimeId, string? currentRootRuntimeId, bool sameWindow, bool sameGeometry,
        bool sameActionGeneration, bool recentlyMutated) =>
        showDiff
        && batchEmpty
        && baselineComplete
        && !string.IsNullOrEmpty(baselineRootRuntimeId)
        && string.Equals(baselineRootRuntimeId, currentRootRuntimeId, StringComparison.Ordinal)
        && sameWindow
        && sameGeometry
        && sameActionGeneration
        && !recentlyMutated;
}
