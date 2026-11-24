import path from 'node:path';
import fs from 'node:fs/promises';
import { existsSync as nodeFsExistsSync } from 'node:fs';
import { shell } from 'electron';
import {
  resolveChannelTarget,
  assertFolderWritable,
  rootKeyFromOptions,
  writeOptionsFromArgs,
  asRecord,
  asString,
  argAt,
  type WorkspaceHandlerMap,
} from './workspaceRpcShared';
import { EXTERNAL_ROOT_KEY, resolveExternalAbsPath, resolveInRoot } from './workspacePath';
import {
  readonlyErrorFor,
  readonlyAnyTypeErrorFor,
} from './explorerReadonlyCore';
import {
  decodeTextBuffer,
  detectLineEndings,
  normalizeLineEndings,
  writeTextFileAtomic,
} from '../../../aiRuntime/core/textEncoding';
import { getIdeToolWorkerClient } from '../../../ai/tools/ide/IdeToolWorkerClient';
import type { YunaFolder } from '../../types/ide/workspaceFolders';

/** 文件写入、重命名、删除与回收站动作 */
export const fsWriteHandlers: WorkspaceHandlerMap = {
  // info 写文件（新建/覆盖；父目录自动创建；可选 rootKey 指向参考项目，受只读门禁约束）
  'fs:writeFile': async ({ folders, root, args }) => {
    const rel = asString(argAt(args, 0));
    const content = asString(argAt(args, 1));
    /** 写操作 options（参考根键 + 只读 glob 门禁） */
    const writeOptions = writeOptionsFromArgs(args);
    const writeRootKey = rootKeyFromOptions(writeOptions);
    // info 外部文件（工作区外拖入编辑器）：rootKey=ext 时按绝对路径直写，
    // info 不经过工作区沙箱与参考项目只读门禁；无归属 folder，因此不参与工作区 LSP 文档同步
    const isExternalWrite = writeRootKey === EXTERNAL_ROOT_KEY;
    let abs = resolveExternalAbsPath(writeRootKey, rel);
    let targetFolder: YunaFolder | null = null;
    if (!abs) {
      // info 已声明外部语义却拿不到绝对路径：明确拒绝（同读取链路，防误写工作区内同名文件）
      if (isExternalWrite) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      if (!root) {
        return { ok: false, error: 'no-workspace' };
      }
      const target = resolveChannelTarget(folders, writeRootKey, rel);
      if (!target) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      const gateError = assertFolderWritable(target.folder);
      if (gateError) {
        return { ok: false, error: gateError };
      }
      // info 只读 glob 门禁：直接调用 RPC 也不得绕过 files.readonlyInclude 规则
      const readonlyError = readonlyErrorFor(writeOptions, rel, false);
      if (readonlyError) {
        return { ok: false, error: readonlyError };
      }
      abs = target.abs;
      targetFolder = target.folder;
    }
    try {
      // info 写入编码（写前嗅探保留原编码）：
      // 显式 encoding 参数优先（渲染层从读响应透传，命中时零整读）；未传且覆盖已有文件时嗅探原编码回写，
      // 避免 GBK/UTF-16 文件被强制 utf-8 重编码；新建文件恒 utf-8
      let writeEncoding = asString(argAt(args, 2)).trim();
      if (!writeEncoding) {
        try {
          const existing = await fs.readFile(abs);
          writeEncoding = decodeTextBuffer(existing).encoding;
        } catch {
          writeEncoding = 'utf8';
        }
      }
      // info 行尾保留：渲染层透传读盘时的行尾类型（编辑器缓冲通常为 LF），按原行尾归一化再落盘
      const writeOptionsRecord = asRecord(writeOptions);
      const targetLineEndings =
        typeof writeOptionsRecord.lineEndings === 'string' ? writeOptionsRecord.lineEndings : undefined;
      const normalizedContent = normalizeLineEndings(content, targetLineEndings);
      // info 原子写：临时文件 + fsync + rename（失败清理/回滚），避免半写与截断；返回磁盘 size/mtime 供渲染层登记基线
      const written = await writeTextFileAtomic(abs, normalizedContent, writeEncoding || 'utf8');
      // info 写盘后经内核 LSP 直写同步（fire-and-forget；worker 不可用时静默；外部文件不参与）
      if (targetFolder) {
        void getIdeToolWorkerClient()
          .lspSync(targetFolder.absPath, abs, normalizedContent, 'workspace-fs-write', 'write', true)
          .catch(() => undefined);
      }
      return {
        ok: true,
        encoding: writeEncoding || 'utf8',
        lineEndings: detectLineEndings(normalizedContent),
        size: written.size,
        mtimeMs: written.mtimeMs,
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },

  // info 重命名（同目录内；返回新相对路径供渲染层更新标签页；可选 rootKey 指向参考项目，受只读门禁约束）
  'fs:renameEntry': async ({ folders, root, args }) => {
    const rel = asString(argAt(args, 0)).replace(/\\/g, '/');
    // info 根目录禁止重命名（越界兜底：渲染层漏网也不下发到 fs）
    if (rel === '') {
      return { ok: false, error: 'root-not-allowed' };
    }
    const nextName = asString(argAt(args, 1)).trim();
    // info 新名必须是纯文件名：禁分隔符与相对目录段，防止改名移动位置
    if (
      !root ||
      !nextName ||
      nextName.includes('/') ||
      nextName.includes('\\') ||
      nextName === '.' ||
      nextName === '..'
    ) {
      return { ok: false, error: 'invalid-rename-payload' };
    }
    const target = resolveChannelTarget(folders, rootKeyFromOptions(writeOptionsFromArgs(args)), rel);
    if (!target) {
      return { ok: false, error: 'path-outside-workspace' };
    }
    const gateError = assertFolderWritable(target.folder);
    if (gateError) {
      return { ok: false, error: gateError };
    }
    /** 写操作 options（参考根键 + 只读 glob 门禁） */
    const renameOptions = writeOptionsFromArgs(args);
    // info 只读 glob 门禁：源条目命中只读规则时拒绝改名
    const sourceError = readonlyAnyTypeErrorFor(renameOptions, rel);
    if (sourceError) {
      return { ok: false, error: sourceError };
    }
    const abs = target.abs;
    // info 根目录越界兜底：按解析后的绝对路径比较，覆盖 '.'、'./'、'a/..' 等归一化写法
    if (path.resolve(abs) === path.resolve(target.folder.absPath)) {
      return { ok: false, error: 'root-not-allowed' };
    }
    const parentDir = path.dirname(abs);
    const nextAbs = path.join(parentDir, nextName);
    if (!resolveInRoot(target.folder.absPath, path.relative(target.folder.absPath, nextAbs))) {
      return { ok: false, error: 'path-outside-workspace' };
    }
    // info 只读 glob 门禁：新路径命中只读规则时同样拒绝（旧名→只读名）
    const nextRel = path.relative(target.folder.absPath, nextAbs).replace(/\\/g, '/');
    const nextReadonlyError = readonlyAnyTypeErrorFor(renameOptions, nextRel);
    if (nextReadonlyError) {
      return { ok: false, error: nextReadonlyError };
    }
    // info 目标已存在显式拒绝（destination exists）：直接 rename 会静默覆盖
    if (nodeFsExistsSync(nextAbs)) {
      return { ok: false, error: 'destination exists' };
    }
    try {
      await fs.rename(abs, nextAbs);
      const parentRel = path.dirname(rel);
      const newRel =
        parentRel === '.' ? nextName : `${parentRel}/${nextName}`;
      return { ok: true, newRel: newRel.replace(/\\/g, '/') };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },

  // info 删除（文件/目录递归；越界拒绝；目标不存在显式报错；可选 rootKey 指向参考项目，受只读门禁约束）
  'fs:removeEntry': async ({ folders, root, args }) => {
    const rel = asString(argAt(args, 0)).replace(/\\/g, '/');
    // info 根目录禁止删除（越界兜底）
    if (rel === '') {
      return { ok: false, error: 'root-not-allowed' };
    }
    if (!root) {
      return { ok: false, error: 'no-workspace' };
    }
    const target = resolveChannelTarget(folders, rootKeyFromOptions(writeOptionsFromArgs(args)), rel);
    if (!target) {
      return { ok: false, error: 'path-outside-workspace' };
    }
    const gateError = assertFolderWritable(target.folder);
    if (gateError) {
      return { ok: false, error: gateError };
    }
    /** 写操作 options（参考根键 + 只读 glob 门禁） */
    const removeOptions = writeOptionsFromArgs(args);
    // info 只读 glob 门禁：目标命中只读规则时拒绝删除
    const readonlyError = readonlyAnyTypeErrorFor(removeOptions, rel);
    if (readonlyError) {
      return { ok: false, error: readonlyError };
    }
    const abs = target.abs;
    // info 根目录越界兜底：按解析后的绝对路径比较，覆盖 '.'、'./'、'a/..' 等归一化写法
    if (path.resolve(abs) === path.resolve(target.folder.absPath)) {
      return { ok: false, error: 'root-not-allowed' };
    }
    // info 存在性检查（not found 拒绝）：force 删除对不存在路径假成功会掩盖状态
    if (!nodeFsExistsSync(abs)) {
      return { ok: false, error: 'not found' };
    }
    try {
      await fs.rm(abs, { recursive: true, force: true });
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },

  // info 移到回收站（shell.trashItem；与 VS Code moveFileToTrash 主删除语义一致；可选 rootKey，受只读门禁约束）
  'fs:trashEntry': async ({ folders, root, args }) => {
    const rel = asString(argAt(args, 0)).replace(/\\/g, '/');
    // info 根目录禁止移入回收站（越界兜底）
    if (rel === '') {
      return { ok: false, error: 'root-not-allowed' };
    }
    if (!root) {
      return { ok: false, error: 'no-workspace' };
    }
    const target = resolveChannelTarget(folders, rootKeyFromOptions(writeOptionsFromArgs(args)), rel);
    if (!target) {
      return { ok: false, error: 'path-outside-workspace' };
    }
    const gateError = assertFolderWritable(target.folder);
    if (gateError) {
      return { ok: false, error: gateError };
    }
    /** 写操作 options（参考根键 + 只读 glob 门禁） */
    const trashOptions = writeOptionsFromArgs(args);
    // info 只读 glob 门禁：目标命中只读规则时拒绝移入回收站
    const readonlyError = readonlyAnyTypeErrorFor(trashOptions, rel);
    if (readonlyError) {
      return { ok: false, error: readonlyError };
    }
    // info 根目录越界兜底：按解析后的绝对路径比较，覆盖 '.'、'./'、'a/..' 等归一化写法
    if (path.resolve(target.abs) === path.resolve(target.folder.absPath)) {
      return { ok: false, error: 'root-not-allowed' };
    }
    // info 归一化为系统分隔符，避免正斜杠导致回收站 API 解析失败
    const trashTarget = path.resolve(target.abs);
    if (!nodeFsExistsSync(trashTarget)) {
      return { ok: false, error: 'not found' };
    }
    try {
      // info shell.trashItem 成功 resolve（Promise<void>），失败 reject——resolve 即视为成功
      await shell.trashItem(trashTarget);
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },
};
