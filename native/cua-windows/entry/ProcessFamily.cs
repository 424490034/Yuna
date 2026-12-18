// Multi-process application window association: component processes share one installation directory.
using System.Runtime.InteropServices;
using System.Text;

namespace DeepSeek.Cua.Windows;

internal static class ProcessFamily
{
    private const uint SnapshotProcesses = 0x00000002;
    private const uint ProcessQueryLimitedInformation = 0x1000;
    private const int MaxAncestorDepth = 64;

    /// <summary>Read the current process parent map from a Toolhelp snapshot.</summary>
    internal static Dictionary<uint, uint> ParentMap()
    {
        var parents = new Dictionary<uint, uint>();
        var snapshot = Win32.CreateToolhelp32Snapshot(SnapshotProcesses, 0);
        if (snapshot == -1) return parents;
        try
        {
            var entry = new Win32.ProcessEntry32 { Size = (uint)Marshal.SizeOf<Win32.ProcessEntry32>() };
            if (!Win32.Process32First(snapshot, ref entry)) return parents;
            do
            {
                parents[entry.ProcessId] = entry.ParentProcessId;
                entry.Size = (uint)Marshal.SizeOf<Win32.ProcessEntry32>();
            }
            while (Win32.Process32Next(snapshot, ref entry));
            return parents;
        }
        finally { Win32.CloseHandle(snapshot); }
    }

    /// <summary>Collect a process and every transitive child process.</summary>
    internal static HashSet<uint> Descendants(uint rootProcessId)
    {
        var result = new HashSet<uint> { rootProcessId };
        var parents = ParentMap();
        var children = new Dictionary<uint, List<uint>>();
        foreach (var pair in parents)
        {
            if (!children.TryGetValue(pair.Value, out var list)) children[pair.Value] = list = [];
            list.Add(pair.Key);
        }
        var queue = new Queue<uint>();
        queue.Enqueue(rootProcessId);
        while (queue.Count > 0)
        {
            var current = queue.Dequeue();
            if (!children.TryGetValue(current, out var list)) continue;
            foreach (var child in list)
            {
                if (result.Add(child)) queue.Enqueue(child);
            }
        }
        return result;
    }

    /// <summary>Whether one process is a transitive parent of another.</summary>
    internal static bool IsAncestor(uint ancestorProcessId, uint descendantProcessId)
    {
        if (ancestorProcessId == 0 || descendantProcessId == 0) return false;
        if (ancestorProcessId == descendantProcessId) return true;
        var parents = ParentMap();
        var current = descendantProcessId;
        for (var depth = 0; depth < MaxAncestorDepth && current != 0; depth++)
        {
            if (!parents.TryGetValue(current, out var parent) || parent == 0 || parent == current) return false;
            if (parent == ancestorProcessId) return true;
            current = parent;
        }
        return false;
    }

    /// <summary>Resolve a process executable path for installation directory checks.</summary>
    internal static string? ExecutablePath(uint processId)
    {
        var process = Win32.OpenProcess(ProcessQueryLimitedInformation, false, processId);
        if (process == 0) return null;
        try
        {
            var buffer = new StringBuilder(1024);
            uint length = (uint)buffer.Capacity;
            return Win32.QueryFullProcessImageName(process, 0, buffer, ref length)
                ? buffer.ToString(0, checked((int)length))
                : null;
        }
        finally { Win32.CloseHandle(process); }
    }

    /// <summary>Whether two processes run from the same installation directory.</summary>
    internal static bool SameDirectory(uint firstProcessId, uint secondProcessId)
    {
        var firstPath = ExecutablePath(firstProcessId);
        var secondPath = ExecutablePath(secondProcessId);
        if (string.IsNullOrEmpty(firstPath) || string.IsNullOrEmpty(secondPath)) return false;
        var firstDirectory = Path.GetDirectoryName(firstPath);
        var secondDirectory = Path.GetDirectoryName(secondPath);
        return !string.IsNullOrEmpty(firstDirectory)
            && string.Equals(firstDirectory, secondDirectory, StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>Collect a process together with same-installation ancestors and descendants.</summary>
    internal static HashSet<uint> FamilyOf(uint processId)
    {
        var family = new HashSet<uint>();
        if (processId == 0) return family;
        var path = ExecutablePath(processId);
        var directory = string.IsNullOrEmpty(path) ? null : Path.GetDirectoryName(path);
        family.Add(processId);
        if (string.IsNullOrEmpty(directory)) return family;
        var parents = ParentMap();
        // Same-directory ancestors represent launcher processes hosting child UI processes.
        var current = processId;
        for (var depth = 0; depth < MaxAncestorDepth && parents.TryGetValue(current, out var parent) && parent != 0 && parent != current; depth++)
        {
            current = parent;
            if (SameDirectory(processId, parent)) family.Add(parent);
        }
        // Same-directory descendants represent UI component processes started by the application.
        var children = new Dictionary<uint, List<uint>>();
        foreach (var pair in parents)
        {
            if (!children.TryGetValue(pair.Value, out var list)) children[pair.Value] = list = [];
            list.Add(pair.Key);
        }
        var queue = new Queue<uint>();
        queue.Enqueue(processId);
        while (queue.Count > 0)
        {
            var currentParent = queue.Dequeue();
            if (!children.TryGetValue(currentParent, out var list)) continue;
            foreach (var child in list)
            {
                if (family.Contains(child) || !SameDirectory(processId, child)) continue;
                family.Add(child);
                queue.Enqueue(child);
            }
        }
        return family;
    }

    /// <summary>Whether one process belongs to the same application family as another.</summary>
    internal static bool Related(uint firstProcessId, uint secondProcessId)
    {
        if (firstProcessId == 0 || secondProcessId == 0) return false;
        if (firstProcessId == secondProcessId) return true;
        return (IsAncestor(firstProcessId, secondProcessId) || IsAncestor(secondProcessId, firstProcessId))
            && SameDirectory(firstProcessId, secondProcessId);
    }
}
