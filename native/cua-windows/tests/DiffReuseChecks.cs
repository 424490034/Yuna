// The O(1) empty-diff reuse is refused whenever any completeness, identity, geometry, or mutation gate fails.
using DeepSeek.Cua.Windows;

internal static class DiffReuseChecks
{
    internal static void Run(Action<bool, string> check)
    {
        check(DiffReuse.CanReuse(true, true, true, "42/7", "42/7", true, true, true, false),
            "A complete unchanged baseline with an empty notification batch can be reused");
        check(!DiffReuse.CanReuse(false, true, true, "42/7", "42/7", true, true, true, false),
            "A full-tree read never takes the diff fast path");
        check(!DiffReuse.CanReuse(true, false, true, "42/7", "42/7", true, true, true, false),
            "A non-empty or overflowed notification batch forces a full walk");
        check(!DiffReuse.CanReuse(true, true, false, "42/7", "42/7", true, true, true, false),
            "An incomplete previous tree is never reused");
        check(!DiffReuse.CanReuse(true, true, true, null, null, true, true, true, false),
            "A missing baseline root identity cannot prove liveness");
        check(!DiffReuse.CanReuse(true, true, true, "42/7", "42/8", true, true, true, false),
            "A changed root identity forces a full walk");
        check(!DiffReuse.CanReuse(true, true, true, "42/7", "42/7", false, true, true, false),
            "Another window or snapshot scope forces a full walk");
        check(!DiffReuse.CanReuse(true, true, true, "42/7", "42/7", true, false, true, false),
            "A geometry or DPI change forces a full walk");
        check(!DiffReuse.CanReuse(true, true, true, "42/7", "42/7", true, true, false, false),
            "Any mutation since the baseline forces a full walk");
        check(!DiffReuse.CanReuse(true, true, true, "42/7", "42/7", true, true, true, true),
            "Recent smooth-scroll or UI settling work forces a full walk");
    }
}
