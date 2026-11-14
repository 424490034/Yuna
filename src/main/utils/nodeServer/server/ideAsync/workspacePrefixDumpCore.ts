import path from 'node:path';
import fs from 'node:fs/promises';
import { getIdeYunaSettingsStore } from '../../../aiRuntime/ide/chat/ideYunaSettingsStore';
import { StoreStorageKey } from '../../../../consts';

/** 读取诊断设置（settings.diagnostics.prefixDump；与 ideChatService 读法同语义，避免反向依赖） */
export function readIdePrefixDumpSettingForRpc(): { enabled: boolean; dir: string } {
  const snapshot = getIdeYunaSettingsStore().get(
    StoreStorageKey.IdeYunaSettingsStore,
  ) as {
    diagnostics?: { prefixDumpEnabled?: unknown; prefixDumpDir?: unknown };
  } | undefined;
  const diag = snapshot?.diagnostics;
  return {
    enabled: diag?.prefixDumpEnabled === true,
    dir: typeof diag?.prefixDumpDir === 'string' ? diag.prefixDumpDir : '',
  };
}

/** 递归统计目录内文件数与字节量（诊断面板展示用；失败按 0 计） */
export async function collectPrefixDumpStats(dir: string): Promise<{ files: number; bytes: number; threads: number }> {
  let files = 0;
  let bytes = 0;
  const threadDirs = new Set<string>();
  const walk = async (current: string, isRoot: boolean): Promise<void> => {
    let entries: import('node:fs').Dirent[];
    try {
      entries = await fs.readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (!isRoot) threadDirs.add(full);
        await walk(full, false);
      } else {
        files += 1;
        try {
          bytes += (await fs.stat(full)).size;
        } catch {
          /* ignore */
        }
      }
    }
  };
  await walk(dir, true);
  return { files, bytes, threads: threadDirs.size };
}

/** 清空诊断目录内容（保留目录本身；返回删除的条目数） */
export async function clearPrefixDumpDir(dir: string): Promise<number> {
  let entries: import('node:fs').Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  let removed = 0;
  for (const entry of entries) {
    try {
      await fs.rm(path.join(dir, entry.name), { recursive: true, force: true });
      removed += 1;
    } catch {
      /* ignore */
    }
  }
  return removed;
}
