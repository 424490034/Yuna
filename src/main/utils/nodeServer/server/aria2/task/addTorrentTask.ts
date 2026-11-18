import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { applyBeforeCreatePluginHooks } from '../../../../downloadPlugins';
import { aria2Logger } from '../../../../logger';
import { updateDirectoryHistory } from '../../../../aria2/utils/directoryHistory';
import { parseTorrentMetadata } from '../../../../aria2/utils/torrent';
import { getAria2TorrentStore } from '../../../../aria2/storage/Aria2TorrentStore';
import { getAria2HistoryStore } from '../../../../aria2/storage/Aria2HistoryStore';
import type { BtDuplicatePolicy } from '../../../../aria2/task/btDuplicatePolicy';
import { getMagnetMetadataManager } from '../../../../aria2/task/magnetMetadataRuntime';
import { readMagnetMetadataSettings } from '../../../../aria2/task/magnetMetadataOptions';
import { setMagnetMetadataProviders } from '../../../../aria2/task/magnetMetadataProvider';
import type { MagnetMetadataEngine } from '../../../../aria2/task/magnetMetadataTypes';
import {
  addParsedBtTask,
  resolveTorrentSelectedFiles,
} from '../../../../aria2/task/torrentTaskAdd';
import {
  SeedTargetError,
  normalizeSeedOptionValues,
} from '../../../../aria2/seedTarget';

/**
 * 添加种子任务请求参数
 */
export interface AddTorrentTaskRequest {
  /** Base64编码的种子文件内容或磁力链接 */
  torrent: string;
  /** 额外下载链接 */
  uris?: string[];
  /** 引擎选项 */
  options?: Record<string, string | string[]>;
  /** 去重策略 */
  duplicatePolicy?: BtDuplicatePolicy;
  /** 待确认的磁力元数据任务 GID */
  metadataGid?: string;
}

type AddTorrentTaskProps = LogicFuncProps<AddTorrentTaskRequest, string[]>;

/**
 * 解析保存目录
 * @param options 引擎选项
 * @returns 保存目录
 */
const resolveSaveDir = (
  options: Record<string, string | string[]> | undefined,
): string => {
  const configured = typeof options?.dir === 'string' ? options.dir.trim() : '';
  if (configured) {
    return configured;
  }
  const fallback = Aria2Application.configManager?.getSystemConfig('dir');
  return typeof fallback === 'string' ? fallback : '';
};

/**
 * 读取用户选择的文件序号
 * @param options 引擎选项
 * @returns 文件序号列表
 */
const readSelectedFiles = (
  options: Record<string, string | string[]> | undefined,
): number[] => {
  const raw = options?.['select-file'];
  if (typeof raw !== 'string') {
    return [];
  }
  return raw
    .split(',')
    .map((item) => Number(item.trim()))
    .filter((item) => Number.isFinite(item) && item > 0);
};

/**
 * 记录下载目录历史
 * @param directory 下载目录
 */
const rememberDirectory = (directory: string): void => {
  if (!directory || !Aria2Application.configManager) {
    return;
  }
  const history =
    (Aria2Application.configManager.getUserConfig(
      'history-directories',
    ) as string[] | undefined) ?? [];
  Aria2Application.configManager.setUserConfig(
    'history-directories',
    updateDirectoryHistory(history, directory),
  );
};

/**
 * 添加种子下载任务
 * 支持BT种子文件下载和磁力链接下载
 */
export default async function addTorrentTask({
  requestBody,
}: AddTorrentTaskProps): Promise<string[]> {
  const request = requestBody.body as AddTorrentTaskRequest;
  const { duplicatePolicy, metadataGid } = request;
  let torrent = request.torrent;
  let uris = request.uris;
  let options = request.options;
  try {
    if (options) {
      normalizeSeedOptionValues(options);
    }
  } catch (error) {
    if (error instanceof SeedTargetError) {
      throw new Error(error.message);
    }
    throw error;
  }

  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }
  setMagnetMetadataProviders({
    getEngine: () =>
      Aria2Application.engineClient as unknown as MagnetMetadataEngine,
    getSettings: () =>
      readMagnetMetadataSettings(Aria2Application.configManager),
  });
  const engine = Aria2Application.engineClient;
  let saveDir = resolveSaveDir(options);

  // 用户确认磁力文件选择后，原地替换元数据任务为正式 BT 任务
  if (metadataGid) {
    const result = await getMagnetMetadataManager().finalize({
      gid: metadataGid,
      selectedFiles: readSelectedFiles(options),
      duplicatePolicy,
      saveDir,
    });
    rememberDirectory(saveDir);
    aria2Logger.info('[Aria2-Server] 磁力任务文件选择已确认', {
      metadataGid,
      newGid: result.gid,
    });
    return [result.gid];
  }

  const isMagnetLink = torrent.startsWith('magnet:');
  // 创建任务前钩子失败不阻断下载，仅使用原始请求继续
  const pluginResult = await applyBeforeCreatePluginHooks({
    taskType: 'torrent',
    uris: isMagnetLink ? [torrent, ...(uris ?? [])] : (uris ?? []),
    saveDir,
    options,
  });
  const pluginUris = pluginResult.request.uris;
  if (isMagnetLink && pluginUris.length > 0) {
    torrent = pluginUris[0];
  }
  uris = isMagnetLink
    ? pluginUris.slice(1)
    : pluginUris.length > 0
      ? pluginUris
      : undefined;
  options = pluginResult.request.options;
  saveDir = pluginResult.request.saveDir;
  if (saveDir) {
    options = { ...(options ?? {}), dir: saveDir };
  }
  if (pluginResult.appliedPlugins.length > 0) {
    aria2Logger.info('[Aria2-Server] 下载插件已应用:', {
      plugins: pluginResult.appliedPlugins,
      errorCount: pluginResult.errors.length,
    });
  }

  if (isMagnetLink) {
    const result = await getMagnetMetadataManager().submit({
      magnetUri: torrent,
      saveDir,
      extraUris: uris,
      options,
      duplicatePolicy,
    });
    let gids: string[];
    if (result.kind === 'passthrough') {
      gids = await engine.addUri({
        uris: [torrent, ...(uris ?? [])],
        options,
      });
    } else {
      gids = [result.gid];
    }
    if (gids.length > 0) {
      getAria2HistoryStore().upsertTaskUris(
        gids.map((gid) => ({ gid, uris: [torrent] })),
      );
    }
    rememberDirectory(saveDir);
    aria2Logger.info('[Aria2-Server] 磁力链接任务已提交:', {
      mode: result.kind,
      count: gids.length,
    });
    return gids;
  }

  let metadata;
  try {
    metadata = parseTorrentMetadata(torrent);
  } catch (error) {
    throw new Error(
      `种子解析失败：${(error as Error).message || '无效的种子文件'}`,
    );
  }
  try {
    getAria2TorrentStore().saveBase64(metadata.infoHash, torrent);
  } catch (err) {
    aria2Logger.warn(
      '[Aria2-Server] 缓存种子文件失败:',
      (err as Error).message,
    );
  }

  const selectedFiles = resolveTorrentSelectedFiles(metadata.files, options);
  const gid = await addParsedBtTask(engine, {
    torrentBase64: torrent,
    infoHash: metadata.infoHash,
    name: metadata.name,
    multiFile: metadata.multiFile,
    files: metadata.files,
    selectedFiles,
    saveDir,
    duplicatePolicy: duplicatePolicy ?? 'reuse',
    options,
    uris,
  });
  if (gid) {
    getAria2HistoryStore().upsertTaskUris([{ gid, uris: uris ?? [] }]);
  }
  rememberDirectory(saveDir);
  aria2Logger.info('[Aria2-Server] 种子文件任务添加成功');
  return [gid];
}
