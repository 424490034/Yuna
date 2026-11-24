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

/** 文本预览默认字节上限（消费端可通过 args.maxBytes 覆盖） */
const MAX_PREVIEW_BYTES = 1_500_000;

/** 文本读取与预览动作 */
export const fsTextHandlers: WorkspaceHandlerMap = {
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
    const maxBytes =
      typeof options.maxBytes === 'number' && options.maxBytes > 0
        ? options.maxBytes
        : MAX_PREVIEW_BYTES;
    if (!root) {
      return { ok: false, error: 'no-workspace' };
    }
    const target = resolveChannelTarget(folders, rootKeyFromOptions(options), rel);
    if (!target) {
      return { ok: false, error: 'path-outside-workspace' };
    }
    try {
      const buf = await fs.readFile(target.abs);
      const fileSize = buf.byteLength;
      // info 二进制粗检：头部 8KB 含 NUL 字节判定为不可预览文本（复用公共检测函数）
      if (isLikelyBinaryBuffer(buf)) {
        return { ok: true, canReadText: false, fileSize, previewKind: 'binary' };
      }
      const truncated = fileSize > maxBytes;
      return {
        ok: true,
        canReadText: true,
        content: (truncated ? buf.subarray(0, maxBytes) : buf).toString('utf-8'),
        fileSize,
        previewKind: truncated ? 'large' : 'text',
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  },
};
