import { dialog } from 'electron';
import type { LogicFuncProps } from '../../router';

/** async 原生对话框请求 */
export type AsyncWindowPickReq = {
  /** open=打开选择 / save=保存路径 */
  mode?: 'open' | 'save';
  /** open 模式下选择类型 */
  kind?: 'file' | 'directory';
  /** 是否允许多选（仅 open+file） */
  multi?: boolean;
  /** 对话框标题 */
  title?: string;
  /** 默认路径（save 场景含默认文件名） */
  defaultPath?: string;
  /** 文件类型过滤器 */
  filters?: Array<{ name: string; extensions: string[] }>;
};

/** 与 term:pickPath / term:pickSavePath 渲染层期望形状对齐 */
export type AsyncWindowPickResp = {
  ok: boolean;
  path?: string;
  paths?: string[];
  canceled?: boolean;
  error?: string;
};

type Props = LogicFuncProps<AsyncWindowPickReq, AsyncWindowPickResp>;

/** async 原生对话框入口（终端 profile 目录/文件浏览、SFTP 上传下载路径选择） */
export default async function (props: Props): Promise<AsyncWindowPickResp> {
  const body = props?.requestBody?.body ?? {};
  const mode = body.mode === 'save' ? 'save' : 'open';

  try {
    if (mode === 'save') {
      // info 保存对话框：返回单个路径
      const result = await dialog.showSaveDialog({
        title: body.title || '保存',
        defaultPath: body.defaultPath,
      });
      if (result.canceled || !result.filePath) {
        return { ok: false, canceled: true };
      }
      return { ok: true, path: result.filePath };
    }

    const kind = body.kind === 'directory' ? 'directory' : 'file';
    const result = await dialog.showOpenDialog({
      title: body.title || '选择',
      properties:
        kind === 'directory'
          ? ['openDirectory']
          : ['openFile', ...(body.multi === true ? ['multiSelections' as const] : [])],
      filters: kind === 'file' ? (body.filters ?? [{ name: 'All Files', extensions: ['*'] }]) : undefined,
      defaultPath: body.defaultPath,
    });
    if (result.canceled || result.filePaths.length === 0) {
      return { ok: false, canceled: true };
    }
    return {
      ok: true,
      path: result.filePaths[0],
      paths: result.filePaths,
    };
  } catch (error) {
    return { ok: false, error: `打开对话框失败: ${(error as Error).message}` };
  }
}
