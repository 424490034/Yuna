import path from 'node:path';
import fs from 'node:fs/promises';
import { existsSync as nodeFsExistsSync } from 'node:fs';
import {
  resolveChannelTarget,
  assertFolderWritable,
  rootKeyFromOptions,
  writeOptionsFromArgs,
  asString,
  argAt,
  type WorkspaceHandlerMap,
} from './workspaceRpcShared';
import { validateEntryName } from './workspaceGuardCore';
import {
  readonlyErrorFor,
  readonlyAnyTypeErrorFor,
  sourceReadonlyErrorFor,
} from './explorerReadonlyCore';

/** 条目新建、复制与移动动作 */
export const entryHandlers: WorkspaceHandlerMap = {
  // info 创建条目（文件/目录；支持 `a/b/c` 多级路径一次创建；段级非法名校验；目标存在拒绝；受只读门禁约束）
  'fs:createEntry': async ({ folders, root, args }) => {
    const relRaw = asString(argAt(args, 0)).replace(/\\/g, '/');
    const kind = asString(argAt(args, 1)) === 'dir' ? 'dir' : 'file';
    if (!root) {
      return { ok: false, error: 'no-workspace' };
    }
    // info 段级校验：拆段逐一校验（中间段同规则），空 rel 拒绝
    const segments = relRaw.split('/').filter((s) => s !== '');
    if (segments.length === 0) {
      return { ok: false, error: 'invalid-entry-name' };
    }
    for (const seg of segments) {
      const invalid = validateEntryName(seg);
      if (invalid) {
        return { ok: false, error: invalid };
      }
    }
    const cleanRel = segments.join('/');
    /** 写操作 options（参考根键 + 只读 glob 门禁） */
    const entryOptions = writeOptionsFromArgs(args);
    const target = resolveChannelTarget(folders, rootKeyFromOptions(entryOptions), cleanRel);
    if (!target) {
      return { ok: false, error: 'path-outside-workspace' };
    }
    const gateError = assertFolderWritable(target.folder);
    if (gateError) {
      return { ok: false, error: gateError };
    }
    // info 只读 glob 门禁：目标路径命中只读规则时拒绝创建
    const readonlyError = readonlyErrorFor(entryOptions, cleanRel, kind === 'dir');
    if (readonlyError) {
      return { ok: false, error: readonlyError };
    }
    // info 目标已存在显式拒绝（与 VS Code 'already exists' 提示语义一致；中间路径允许已存在）
    if (nodeFsExistsSync(target.abs)) {
      return { ok: false, error: 'destination exists' };
    }
    try {
      if (kind === 'dir') {
        await fs.mkdir(target.abs, { recursive: true });
      } else {
        await fs.mkdir(path.dirname(target.abs), { recursive: true });
        await fs.writeFile(target.abs, '');
      }
      return { ok: true, rel: cleanRel };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },

  // info 复制条目（递归；同根内 src → destDir/nextName；目标存在拒绝；复制进自身子目录拒绝；受只读门禁约束）
  'fs:copyEntry': async ({ folders, root, args }) => {
    const srcRel = asString(argAt(args, 0)).replace(/\\/g, '/');
    const destDirRel = asString(argAt(args, 1)).replace(/\\/g, '/');
    const nextName = asString(argAt(args, 2));
    if (!root) {
      return { ok: false, error: 'no-workspace' };
    }
    const invalidName = validateEntryName(nextName);
    if (invalidName) {
      return { ok: false, error: invalidName };
    }
    const src = resolveChannelTarget(folders, rootKeyFromOptions(writeOptionsFromArgs(args)), srcRel);
    if (!src) {
      return { ok: false, error: 'path-outside-workspace' };
    }
    const gateError = assertFolderWritable(src.folder);
    if (gateError) {
      return { ok: false, error: gateError };
    }
    if (!nodeFsExistsSync(src.abs)) {
      return { ok: false, error: 'not found' };
    }
    /** 写操作 options（参考根键 + 只读 glob 门禁） */
    const copyOptions = writeOptionsFromArgs(args);
    const destRel = destDirRel ? `${destDirRel}/${nextName}` : nextName;
    const dest = resolveChannelTarget(folders, rootKeyFromOptions(copyOptions), destRel);
    if (!dest) {
      return { ok: false, error: 'path-outside-workspace' };
    }
    // info src === dest 或 dest 位于 src 内部（目录复制进自身）拒绝
    if (dest.abs === src.abs || dest.abs.startsWith(src.abs + path.sep)) {
      return { ok: false, error: 'invalid-copy-target' };
    }
    // info 只读 glob 门禁：复制只校验目标（读取源内容不受只读约束）
    const readonlyError = readonlyAnyTypeErrorFor(copyOptions, destRel);
    if (readonlyError) {
      return { ok: false, error: readonlyError };
    }
    if (nodeFsExistsSync(dest.abs)) {
      return { ok: false, error: 'destination exists' };
    }
    try {
      await fs.cp(src.abs, dest.abs, { recursive: true, errorOnExist: true, force: false });
      return { ok: true, rel: destRel };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },

  // info 移动条目（同根内 rename；优先原子 rename，跨盘符降级 cp+rm；其余校验与 copyEntry 一致）
  'fs:moveEntry': async ({ folders, root, args }) => {
    const srcRel = asString(argAt(args, 0)).replace(/\\/g, '/');
    const destDirRel = asString(argAt(args, 1)).replace(/\\/g, '/');
    const nextName = asString(argAt(args, 2));
    if (!root) {
      return { ok: false, error: 'no-workspace' };
    }
    const invalidName = validateEntryName(nextName);
    if (invalidName) {
      return { ok: false, error: invalidName };
    }
    /** 写操作 options（参考根键 + 只读 glob 门禁） */
    const moveOptions = writeOptionsFromArgs(args);
    const src = resolveChannelTarget(folders, rootKeyFromOptions(moveOptions), srcRel);
    if (!src) {
      return { ok: false, error: 'path-outside-workspace' };
    }
    const gateError = assertFolderWritable(src.folder);
    if (gateError) {
      return { ok: false, error: gateError };
    }
    // info 只读 glob 门禁：移动会移除源条目，源命中只读规则时拒绝
    const sourceError = sourceReadonlyErrorFor(moveOptions, srcRel);
    if (sourceError) {
      return { ok: false, error: sourceError };
    }
    if (!nodeFsExistsSync(src.abs)) {
      return { ok: false, error: 'not found' };
    }
    const destRel = destDirRel ? `${destDirRel}/${nextName}` : nextName;
    const dest = resolveChannelTarget(folders, rootKeyFromOptions(moveOptions), destRel);
    if (!dest) {
      return { ok: false, error: 'path-outside-workspace' };
    }
    if (dest.abs === src.abs || dest.abs.startsWith(src.abs + path.sep)) {
      return { ok: false, error: 'invalid-move-target' };
    }
    // info 只读 glob 门禁：目标路径命中只读规则时同样拒绝
    const targetError = readonlyAnyTypeErrorFor(moveOptions, destRel);
    if (targetError) {
      return { ok: false, error: targetError };
    }
    if (nodeFsExistsSync(dest.abs)) {
      return { ok: false, error: 'destination exists' };
    }
    try {
      try {
        await fs.rename(src.abs, dest.abs);
      } catch (err) {
        // info 跨盘符 EXDEV：rename 原子性不可用，降级复制后删除源
        const code = (err as NodeJS.ErrnoException)?.code;
        if (code !== 'EXDEV') {
          throw err;
        }
        await fs.cp(src.abs, dest.abs, { recursive: true, errorOnExist: true, force: false });
        await fs.rm(src.abs, { recursive: true, force: true });
      }
      return { ok: true, rel: destRel };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },
};
