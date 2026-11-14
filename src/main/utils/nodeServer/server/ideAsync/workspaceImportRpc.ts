import path from 'node:path';
import fs from 'node:fs/promises';
import { existsSync as nodeFsExistsSync, type Stats } from 'node:fs';
import { randomUUID } from 'node:crypto';
import {
  resolveChannelTarget,
  assertFolderWritable,
  rootKeyFromOptions,
  asRecord,
  asString,
  argAt,
  type WorkspaceHandlerMap,
} from './workspaceRpcShared';
import { copyFileChunked } from '../../../aiRuntime/ide/transfer/blobChunkTransfer';
import { pushWorkspaceTransferProgress } from '../../../aiRuntime/ide/transfer/transferProgressPush';
import { validateEntryName } from './workspaceGuardCore';
import { readonlyErrorFor } from './explorerReadonlyCore';
import { isUncNetworkPath } from './clipboardFilePathsCore';
import {
  copyEntryWithAtomicReplace,
  isSameResolvedPath,
  parseOverwriteNames,
} from './workspaceImportGuards';
import {
  incrementalEntryName,
  type IncrementalNamingMode,
} from '../../../../../shared/ide/incrementalNaming';
import { syncWorkspaceWatchers } from './workspaceFsWatcher';

/** 大文件分片复制阈值（字节）：超过后走断点续传 + 摘要校验 + 进度广播 */
const LARGE_FILE_CHUNK_THRESHOLD = 4 * 1024 * 1024;

/** 导入重名增量命名探测上限（防止极端目录下无限探测） */
const IMPORT_NAME_ATTEMPT_LIMIT = 500;

/**
 * 规整导入重名命名策略：非法取值或缺省一律回落 simple（与渲染层粘贴策略默认一致）。
 * @param value 渲染层透传的策略值
 */
function importNamingModeOf(value: unknown): IncrementalNamingMode {
  return value === 'smart' || value === 'disabled' ? value : 'simple';
}

/**
 * 在目标目录内解析可用条目名：原名空闲直接用原名，否则按策略递增探测。
 * @returns 可用名；禁用策略冲突或探测上限用尽返回 null（由调用方按跳过项上报，不静默改名）
 */
function resolveAvailableEntryName(
  dirAbs: string,
  name: string,
  mode: IncrementalNamingMode,
): string | null {
  if (!nodeFsExistsSync(path.join(dirAbs, name))) {
    return name;
  }
  if (mode === 'disabled') {
    return null;
  }
  for (let ordinal = 1; ordinal <= IMPORT_NAME_ATTEMPT_LIMIT; ordinal += 1) {
    const candidate = incrementalEntryName(name, ordinal, mode);
    if (!nodeFsExistsSync(path.join(dirAbs, candidate))) {
      return candidate;
    }
  }
  return null;
}

/** 仓外条目导入动作 */
export const importHandlers: WorkspaceHandlerMap = {
  // info 导入仓外条目（外部拖放）：绝对路径源 → 目标目录内复制，重名按增量命名避让；
  // info 目标目录受沙箱与参考根写门禁约束，源必须为仓外绝对路径且存在；
  // info 逐项独立成败（单项失败只进 skipped，不影响同批其余项），空源列表拒绝
  'fs:importEntries': async ({ folders, root, args }) => {
    const payload = asRecord(argAt(args, 0));
    if (!root) {
      return { ok: false, error: 'no-workspace' };
    }
    const rawPaths = (Array.isArray(payload.absPaths) ? payload.absPaths : []).filter(
      (p): p is string => typeof p === 'string' && p.trim() !== '',
    );
    if (rawPaths.length === 0) {
      return { ok: false, error: 'invalid-import-payload' };
    }
    const destDirRel = asString(payload.destDirRel).replace(/\\/g, '/');
    const namingMode = importNamingModeOf(payload.incrementalNaming);
    // info 覆盖白名单：仅确认弹窗展示过的冲突条目名允许替换，其余仍走增量命名/跳过
    const overwriteNames = parseOverwriteNames(payload.overwriteNames);
    const dest = resolveChannelTarget(folders, rootKeyFromOptions(payload), destDirRel);
    if (!dest) {
      return { ok: false, error: 'path-outside-workspace' };
    }
    const gateError = assertFolderWritable(dest.folder);
    if (gateError) {
      return { ok: false, error: gateError };
    }
    // info 只读 glob 门禁：目标目录命中只读规则时拒绝导入（导入载荷本身携带 readonlyGlobs）
    const readonlyError = readonlyErrorFor(payload, destDirRel, true);
    if (readonlyError) {
      return { ok: false, error: readonlyError };
    }
    try {
      const destStat = await fs.stat(dest.abs);
      if (!destStat.isDirectory()) {
        return { ok: false, error: 'not-a-directory' };
      }
    } catch {
      return { ok: false, error: 'path-not-found' };
    }
    const imported: Array<{ name: string; rel: string; isDir: boolean; overwritten?: boolean }> = [];
    const skipped: Array<{ name: string; reason: string }> = [];
    /**
     * 复制源到指定路径（调用方决定临时名或最终名）。
     * 大文件走分片复制并按百分比节流广播进度；普通条目保持「绝不静默覆盖」语义。
     */
    const copySourceTo = async (
      srcAbs: string,
      srcStat: Stats,
      copyAbs: string,
      displayName: string,
    ): Promise<void> => {
      if (srcStat.isFile() && srcStat.size >= LARGE_FILE_CHUNK_THRESHOLD) {
        // info 大文件走分片复制：断点续传 + 摘要校验，并按百分比节流广播进度
        const transferId = randomUUID();
        let lastBucket = -1;
        let lastPhase = '';
        await copyFileChunked(srcAbs, copyAbs, {
          onProgress: (progress) => {
            const bucket =
              progress.phase === 'verify' ? 100 : Math.floor(progress.percent / 10) * 10;
            if (progress.phase === lastPhase && bucket === lastBucket) {
              return;
            }
            lastPhase = progress.phase;
            lastBucket = bucket;
            pushWorkspaceTransferProgress({
              id: transferId,
              name: displayName,
              copiedBytes: progress.copiedBytes,
              totalBytes: progress.totalBytes,
              percent: progress.phase === 'verify' ? 99 : progress.percent,
              phase: progress.phase,
            });
          },
        });
        pushWorkspaceTransferProgress({
          id: transferId,
          name: displayName,
          copiedBytes: srcStat.size,
          totalBytes: srcStat.size,
          percent: 100,
          phase: 'done',
        });
        return;
      }
      // info force=false + errorOnExist=true：绝不静默覆盖同名条目（探测与落盘间存在竞态时以失败上报）
      await fs.cp(srcAbs, copyAbs, {
        recursive: srcStat.isDirectory(),
        errorOnExist: true,
        force: false,
      });
    };
    for (const rawAbs of rawPaths) {
      // info UNC 网络路径一律拒绝：不发起远端 IO，也不跨网络复制到工作区
      if (isUncNetworkPath(rawAbs.trim())) {
        const segs = rawAbs.trim().replace(/\\/g, '/').split('/').filter(Boolean);
        skipped.push({ name: segs[segs.length - 1] ?? rawAbs, reason: 'network-path' });
        continue;
      }
      const srcAbs = path.resolve(rawAbs);
      const name = path.basename(srcAbs);
      // info 条目名合法性：与仓内新建/复制同规则（非法字符/段尾点/..）
      const invalidName = validateEntryName(name);
      if (invalidName) {
        skipped.push({ name, reason: invalidName });
        continue;
      }
      let srcStat: Stats;
      try {
        srcStat = await fs.stat(srcAbs);
      } catch {
        skipped.push({ name, reason: 'path-not-found' });
        continue;
      }
      // info 源为目标目录自身或其祖先时拒绝：递归复制会写入自身（无效拷贝 / 无限膨胀）
      if (srcAbs === dest.abs || dest.abs.startsWith(srcAbs + path.sep)) {
        skipped.push({ name, reason: 'invalid-copy-target' });
        continue;
      }
      /** 是否允许覆盖该条目（需同时命中确认白名单） */
      const allowOverwrite = overwriteNames.has(name);
      // info 同路径导入禁止覆盖：目标即源本身，替换会先删源导致数据丢失
      if (
        allowOverwrite &&
        isSameResolvedPath(srcAbs, path.join(dest.abs, name))
      ) {
        skipped.push({ name, reason: 'same-path' });
        continue;
      }
      // info 白名单内保留原名；其余按增量命名策略挑选可用名（绝不删除既有条目）
      const finalName = allowOverwrite ? name : resolveAvailableEntryName(dest.abs, name, namingMode);
      if (!finalName) {
        skipped.push({ name, reason: namingMode === 'disabled' ? 'name-conflict' : 'name-unavailable' });
        continue;
      }
      try {
        const targetAbs = path.join(dest.abs, finalName);
        /** 是否实际替换了既有条目 */
        let replacedExisting = false;
        if (allowOverwrite) {
          // info 先复制到临时名，成功后原子替换目标；失败保留原目标
          const replaceResult = await copyEntryWithAtomicReplace({
            targetAbs,
            copyTo: (tempAbs) => copySourceTo(srcAbs, srcStat, tempAbs, finalName),
          });
          replacedExisting = replaceResult.replacedExisting;
        } else {
          await copySourceTo(srcAbs, srcStat, targetAbs, finalName);
        }
        imported.push({
          name: finalName,
          rel: destDirRel ? `${destDirRel}/${finalName}` : finalName,
          isDir: srcStat.isDirectory(),
          ...(replacedExisting ? { overwritten: true } : {}),
        });
      } catch (err) {
        skipped.push({ name, reason: err instanceof Error ? err.message : String(err) });
      }
    }
    return { ok: true, imported, skipped };
  },

  // info 文件监听集合同步（渲染层在 folders 变化时全量同步；watcher 模块防抖广播 workspaceFsChanged）
  'fs:watchSync': ({ args, yunaWinId }) => {
    const rawEntries = Array.isArray(argAt(args, 0)) ? (argAt(args, 0) as unknown[]) : [];
    const entries = rawEntries
      .map((raw) => {
        const rec = asRecord(raw);
        return {
          rootKey: asString(rec.rootKey),
          absPath: asString(rec.absPath),
          exists: typeof rec.exists === 'boolean' ? rec.exists : undefined,
        };
      })
      .filter((e) => e.rootKey && e.absPath);
    // info 携带窗口身份同步：按窗口登记业主（同一根被多窗口监听时取并集，后调用者不误关他人监听）
    syncWorkspaceWatchers(entries, yunaWinId || undefined);
    return { ok: true };
  },
};
