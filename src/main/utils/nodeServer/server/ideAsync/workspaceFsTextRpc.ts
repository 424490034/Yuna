import fs from 'node:fs/promises';
import {
  resolveChannelTarget,
  rootKeyFromOptions,
  asRecord,
  asString,
  argAt,
  type WorkspaceHandlerMap,
} from './workspaceRpcShared';
import { EXTERNAL_ROOT_KEY, resolveExternalAbsPath } from './workspacePath';
import {
  EDITOR_READ_MAX_BYTES,
  isLikelyBinaryBuffer,
} from './workspaceGuardCore';
import { decodeTextBuffer, detectLineEndings } from '../../../aiRuntime/core/textEncoding';
import { BYTE_RANGE_MAX_LENGTH, alignUtf8Prefix } from './workspaceByteReadCore';
import { fsRangeHandlers, readFileWindow } from './workspaceFsRangeRpc';
import { mediaPreviewKindFromPath } from './mediaAccessCore';

/** 文本预览默认字节上限（消费端可通过 args.maxBytes 覆盖） */
const MAX_PREVIEW_BYTES = 1_500_000;

/** 文本读取与预览动作（合并字节区间读取动作） */
export const fsTextHandlers: WorkspaceHandlerMap = {
  ...fsRangeHandlers,

  // info 读取文本文件（编辑器主路径，越界拒绝；可选 rootKey 指向参考项目）
  'fs:readFile': async ({ folders, root, args }) => {
    const rel = asString(argAt(args, 0));
    const readRootKey = rootKeyFromOptions(argAt(args, 1));
    // info 外部文件（工作区外拖入编辑器）：rootKey=ext 时按绝对路径直读，
    // info 不经过工作区沙箱，也不要求已打开工作区（空窗口直接打开文件的场景）
    const isExternalRead = readRootKey === EXTERNAL_ROOT_KEY;
    let abs = resolveExternalAbsPath(readRootKey, rel);
    if (!abs) {
      // info 已声明外部语义却拿不到绝对路径：明确拒绝，不放行到工作区相对路径解析
      // info（否则会把仓外文件误读成工作区内的同名文件）
      if (isExternalRead) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      if (!root) {
        return { ok: false, error: 'no-workspace' };
      }
      abs = resolveChannelTarget(folders, readRootKey, rel)?.abs ?? null;
    }
    if (!abs) {
      return { ok: false, error: 'path-outside-workspace' };
    }
    try {
      // info 大小上限（2MB）：编辑器场景拒绝全量读取，防超大文件拖垮渲染层
      const stat = await fs.stat(abs);
      if (stat.size > EDITOR_READ_MAX_BYTES) {
        return { ok: false, error: 'file-too-large' };
      }
      // info 二进制粗检（头部 8KB NUL 字节）：拒绝二进制文件进编辑器
      const buf = await fs.readFile(abs);
      if (isLikelyBinaryBuffer(buf)) {
        return { ok: false, error: 'binary-file' };
      }
      // info 编码嗅探（readTextFileSyncWithMetadata）：非 UTF-8 文件返回实际编码，
      // 渲染层写回时透传 encoding 即可按原编码落盘，避免 GBK/UTF-16 编辑重编码乱码
      const decoded = decodeTextBuffer(buf);
      // info 首开单读：size/mtimeMs 复用读取前的 stat（不额外读盘），行尾按已解码文本判定；
      // 渲染层登记为对账基线，后续按 mtime+size 短路，写盘时透传编码与行尾
      return {
        ok: true,
        content: decoded.text,
        encoding: decoded.encoding,
        lineEndings: detectLineEndings(decoded.text),
        size: stat.size,
        mtimeMs: stat.mtimeMs,
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },

  // info 文本预览（侧栏预览面板；与渲染端 SafeTextPreviewReadResult 契约一致，按 maxBytes 字节截断；可选 rootKey 指向参考项目）
  'fs:readTextPreview': async ({ folders, root, args }) => {
    const rel = asString(argAt(args, 0));
    const options = asRecord(argAt(args, 1));
    const requestedBytes =
      typeof options.maxBytes === 'number' && options.maxBytes > 0
        ? options.maxBytes
        : MAX_PREVIEW_BYTES;
    // info 预览窗口受单次读取硬上限约束，避免消费端传入超大值拖垮主进程
    const maxBytes = Math.min(requestedBytes, BYTE_RANGE_MAX_LENGTH);
    if (!root) {
      return { ok: false, error: 'no-workspace' };
    }
    const target = resolveChannelTarget(folders, rootKeyFromOptions(options), rel);
    if (!target) {
      return { ok: false, error: 'path-outside-workspace' };
    }
    try {
      const stat = await fs.stat(target.abs);
      if (!stat.isFile()) {
        return { ok: false, error: 'not-a-file' };
      }
      const fileSize = stat.size;
      // info 图片扩展名直接按图片预览分流，避免二进制探测把它归为 binary
      if (mediaPreviewKindFromPath(target.abs) === 'image') {
        return {
          ok: true,
          canReadText: false,
          fileSize,
          previewKind: 'image',
          encoding: 'binary',
          truncated: false,
          totalBytes: fileSize,
          bytesRead: 0,
        };
      }
      if (fileSize === 0) {
        return {
          ok: true,
          canReadText: true,
          content: '',
          fileSize,
          previewKind: 'text',
          encoding: 'utf8',
          truncated: false,
          totalBytes: 0,
          bytesRead: 0,
        };
      }
      // info 仅读取预览窗口（少量越界字节用于补全末尾多字节字符），不整文件读入内存
      const windowBytes = Math.min(fileSize, maxBytes + 4);
      const head = await readFileWindow(target.abs, 0, windowBytes);
      // info 二进制粗检：头部 8KB 含 NUL 字节判定为不可预览文本（复用公共检测函数）
      if (isLikelyBinaryBuffer(head)) {
        return {
          ok: true,
          canReadText: false,
          fileSize,
          previewKind: 'binary',
          encoding: 'binary',
          truncated: false,
          totalBytes: fileSize,
          bytesRead: 0,
        };
      }
      const truncated = fileSize > maxBytes;
      // info 按 UTF-8 字符边界截断，避免预览末尾出现半个多字节字符
      const aligned = alignUtf8Prefix(head, truncated ? maxBytes : head.byteLength);
      const decoded = decodeTextBuffer(head.subarray(0, aligned.end));
      return {
        ok: true,
        canReadText: true,
        content: decoded.text,
        fileSize,
        previewKind: truncated ? 'large' : 'text',
        encoding: decoded.encoding,
        truncated,
        totalBytes: fileSize,
        bytesRead: aligned.end,
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },
};
