// Blocking UIA calls run on isolated workers; the caller still observes its timeout, failure, and cancellation.
using DeepSeek.Cua.Protocol;
using DeepSeek.Cua.Windows;

internal static class DetachedMtaChecks
{
    internal static async Task Run(Action<bool, string> check)
    {
        check(await DetachedMta.Run(() => 42, CancellationToken.None,
            new TaskCompletionSource<NativeFailure>().Task,
            TimeSpan.FromSeconds(1), "ACTION_PENDING", "unexpected timeout") == 42,
            "An isolated MTA worker returns a completed operation");
        var thrown = false;
        try
        {
            await DetachedMta.Run<int>(() => throw new InvalidOperationException("provider failed"), CancellationToken.None,
                new TaskCompletionSource<NativeFailure>().Task,
                TimeSpan.FromSeconds(1), "ACTION_PENDING", "unexpected timeout");
        }
        catch (InvalidOperationException error) { thrown = error.Message == "provider failed"; }
        check(thrown, "An isolated worker preserves the provider exception");

        using var release = new ManualResetEventSlim(false);
        var clock = System.Diagnostics.Stopwatch.StartNew();
        var timedOut = false;
        try
        {
            await DetachedMta.Run(() => { release.Wait(); return true; }, CancellationToken.None,
                new TaskCompletionSource<NativeFailure>().Task,
                TimeSpan.FromMilliseconds(50), "ACTION_PENDING", "modal provider still waiting");
        }
        catch (NativeFailure failure) { timedOut = failure.Code == "ACTION_PENDING"; }
        clock.Stop();
        check(timedOut && clock.ElapsedMilliseconds < 1000, "A blocked provider returns ACTION_PENDING at the caller deadline");
        release.Set();

        using var failureRelease = new ManualResetEventSlim(false);
        var failureSource = new TaskCompletionSource<NativeFailure>(TaskCreationOptions.RunContinuationsAsynchronously);
        var failureClock = System.Diagnostics.Stopwatch.StartNew();
        var observe = DetachedMta.Run(() => { failureRelease.Wait(); return true; }, CancellationToken.None,
            failureSource.Task, TimeSpan.FromSeconds(10), "ACTION_PENDING", "unexpected timeout");
        await Task.Delay(20);
        failureSource.SetResult(new NativeFailure("AX_TIMEOUT", "provider did not answer"));
        var observed = false;
        try { await observe; }
        catch (NativeFailure failure) { observed = failure.Code == "AX_TIMEOUT"; }
        failureClock.Stop();
        check(observed && failureClock.ElapsedMilliseconds < 1000, "An AX timeout from the worker releases the request without waiting for its deadline");
        failureRelease.Set();

        using var cancelRelease = new ManualResetEventSlim(false);
        using var cancellation = new CancellationTokenSource(20);
        var cancelled = false;
        try
        {
            await DetachedMta.Run(() => { cancelRelease.Wait(); return true; }, cancellation.Token,
                new TaskCompletionSource<NativeFailure>().Task, TimeSpan.FromSeconds(10), "ACTION_PENDING", "unexpected timeout");
        }
        catch (OperationCanceledException) { cancelled = true; }
        check(cancelled, "Request cancellation stops waiting for an isolated provider");
        cancelRelease.Set();
    }
}
