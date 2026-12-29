// A short-lived MTA worker keeps a provider that blocks inside a synchronous UIA call from holding the shared queue.
// If the provider never returns, the worker stays parked until process exit; the request still answers at its deadline.
using System.Runtime.InteropServices;
using DeepSeek.Cua.Protocol;

namespace DeepSeek.Cua.Windows;

internal static class DetachedMta
{
    private static Task<T> Start<T>(Func<T> work)
    {
        var result = new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
        var thread = new Thread(() =>
        {
            var initialized = false;
            try
            {
                var hr = Win32.RoInitialize(1);
                if (hr < 0) Marshal.ThrowExceptionForHR(hr);
                initialized = true;
                result.TrySetResult(work());
            }
            catch (Exception error) { result.TrySetException(error); }
            finally { if (initialized) Win32.RoUninitialize(); }
        }) { IsBackground = true, Name = "dsh-cua-uia-detached" };
        thread.SetApartmentState(ApartmentState.MTA);
        thread.Start();
        return result.Task;
    }

    /// <summary>Run one operation on an isolated MTA worker and stop waiting at the limit, request cancellation, or AX failure.</summary>
    internal static async Task<T> Run<T>(Func<T> work, CancellationToken cancellation, Task<NativeFailure> failure,
        TimeSpan limit, string timeoutCode, string timeoutMessage)
    {
        var operation = Start(work);
        _ = operation.ContinueWith(completed => { _ = completed.Exception; }, CancellationToken.None,
            TaskContinuationOptions.OnlyOnFaulted | TaskContinuationOptions.ExecuteSynchronously, TaskScheduler.Default);
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellation);
        var deadline = Task.Delay(limit < TimeSpan.Zero ? TimeSpan.Zero : limit, timeout.Token);
        var completed = await Task.WhenAny(operation, failure, deadline);
        timeout.Cancel();
        if (completed == operation) return await operation;
        if (completed == failure) throw await failure;
        cancellation.ThrowIfCancellationRequested();
        throw new NativeFailure(timeoutCode, timeoutMessage);
    }
}
