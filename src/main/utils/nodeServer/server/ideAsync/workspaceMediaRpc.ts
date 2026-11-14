import fs from 'node:fs/promises';
import { dialog } from 'electron';
import { getYunaWindowById } from '../../../routerWin/ide/yunaAppWindow';
import {
  resolveChannelTarget,
  rootKeyFromOptions,
  asRecord,
  asString,
  argAt,
  type WorkspaceHandlerMap,
} from './workspaceRpcShared';
import { EXTERNAL_ROOT_KEY, resolveExternalAbsPath } from './workspacePath';
import { issueMediaToken, mediaMimeForPath } from './mediaAccessCore';
import { copyIntoYunaAttachments } from './yunaImageAttachmentCore';
import {
  isImagePath,
  probeImageMetaFromPath,
  type ComposerImageMetaDto,
} from './imageMetaUtil';

/** 媒体授权与图片选择动作 */
export const mediaHandlers: WorkspaceHandlerMap = {
  // info 媒体预览读取授权：校验媒体类型后签发短期 token（GET 端点凭 token 流式读取，支持外部文件）
  'workspace:mediaToken': async ({ folders, root, args, yunaWinId }) => {
    const payload = asRecord(argAt(args, 0));
    const rel = asString(payload.rel);
    const mediaRootKey = rootKeyFromOptions(payload);
    const isExternalRead = mediaRootKey === EXTERNAL_ROOT_KEY;
    let abs = resolveExternalAbsPath(mediaRootKey, rel);
    if (!abs) {
      if (isExternalRead) {
        return { ok: false, error: 'path-outside-workspace' };
      }
      if (!root) {
        return { ok: false, error: 'no-workspace' };
      }
      abs = resolveChannelTarget(folders, mediaRootKey, rel)?.abs ?? null;
    }
    if (!abs) {
      return { ok: false, error: 'path-outside-workspace' };
    }
    const mime = mediaMimeForPath(abs);
    if (!mime) {
      return { ok: false, error: 'unsupported-media' };
    }
    try {
      const stat = await fs.stat(abs);
      if (!stat.isFile()) {
        return { ok: false, error: 'not-a-file' };
      }
      const record = issueMediaToken({
        absPath: abs,
        mime,
        size: stat.size,
        winId: yunaWinId,
      });
      return {
        ok: true,
        token: record.token,
        mime: record.mime,
        size: record.size,
        expiresAt: record.expiresAt,
      };
    } catch {
      return { ok: false, error: 'not-found' };
    }
  },

  // info 选择本地图片入会话（多选；拷贝进附件目录返回虚拟 relPath）
  'workspace:pickComposerImages': async ({ yunaWinId }) => {
    const parent = getYunaWindowById(yunaWinId) ?? undefined;
    const options = {
      properties: ['openFile', 'multiSelections'] as Array<
        'openFile' | 'multiSelections'
      >,
      filters: [
        { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] },
      ],
    };
    const result = parent
      ? await dialog.showOpenDialog(parent, options)
      : await dialog.showOpenDialog(options);
    if (result.canceled || result.filePaths.length === 0) {
      return { ok: false, canceled: true };
    }
    const attachments: Array<{ relPath: string; imageMeta?: ComposerImageMetaDto }> = [];
    for (const absPath of result.filePaths) {
      const relPath = await copyIntoYunaAttachments(absPath);
      if (!relPath) {
        continue;
      }
      // info 选图入会话：图片文件探测元数据附在返回项（非图片/解析失败不带该字段）
      const imageMeta = isImagePath(absPath)
        ? await probeImageMetaFromPath(absPath, relPath)
        : null;
      attachments.push(imageMeta ? { relPath, imageMeta } : { relPath });
    }
    if (attachments.length === 0) {
      return { ok: false, error: 'copy-attachment-failed' };
    }
    return { ok: true, attachments };
  },
};
