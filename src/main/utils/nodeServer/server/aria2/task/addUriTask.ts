import path from 'node:path';
import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { applyBeforeCreatePluginHooks } from '../../../../downloadPlugins';
import { aria2Logger } from '../../../../logger';
import { updateDirectoryHistory } from '../../../../aria2/utils/directoryHistory';
import { getAria2HistoryStore } from '../../../../aria2/storage/Aria2HistoryStore';
import type { BtDuplicatePolicy } from '../../../../aria2/task/btDuplicatePolicy';
import {
  assertNoBtStorageOperationOverlap,
  findBtOutputConflict,
} from '../../../../aria2/task/btOutputConflict';
import {
  attachBtOutputGid,
  releaseBtOutputReservation,
  reserveBtOutput,
  withBtOutputAdmission,
} from '../../../../aria2/task/btOutputReservation';
import { pickAvailableOutputName } from '../../../../aria2/task/outputNaming';
import { getMagnetMetadataManager } from '../../../../aria2/task/magnetMetadataRuntime';
import { readMagnetMetadataSettings } from '../../../../aria2/task/magnetMetadataOptions';
import { setMagnetMetadataProviders } from '../../../../aria2/task/magnetMetadataProvider';
import type { MagnetMetadataEngine } from '../../../../aria2/task/magnetMetadataTypes';
import {
  SeedTargetError,
  normalizeSeedOptionValues,
} from '../../../../aria2/seedTarget';

/**
 * 添加URI任务请求参数
 */
export interface AddUriTaskRequest {
  /** 下载链接列表 */
  uris: string[];
  /** 输出文件名列表 */
  outs?: string[];
  /** 引擎选项 */
  options?: Record<string, string | string[]>;
  /** 去重策略 */
  duplicatePolicy?: BtDuplicatePolicy;
}

type AddUriTaskProps = LogicFuncProps<AddUriTaskRequest, string[]>;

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
 * 规范化输出文件名，阻断路径分隔符逃逸
 * @param outs 原始输出文件名
 * @returns 安全输出文件名
 */
const sanitizeOutputNames = (
  outs: string[] | undefined,
): string[] | undefined => {
  if (!outs) {
    return undefined;
  }
  return outs.map((value) => {
    if (!value) {
      return '';
    }
    const base = path.basename(value.replace(/\\/g, '/')).trim();
    if (!base || base === '.' || base === '..') {
      throw new Error('输出文件名不合法');
    }
    return base;
  });
};

/** 输出文件准备结果 */
interface PreparedOutputs {
  /** 最终输出文件名（冲突时已按 Chrome 风格改名） */
  outs: string[] | undefined;
  /** 预留标识列表 */
  reservationIds: string[];
}

/**
 * 准备并预留输出文件
 * 非覆盖模式下同名冲突自动改名为 `name (1).ext`，避免直接报错
 * @param saveDir 保存目录
 * @param outs 输出文件名
 * @param allowOverwrite 是否允许覆盖同名文件
 * @returns 最终文件名与预留标识
 */
const prepareOutputs = async (
  saveDir: string,
  outs: string[] | undefined,
  allowOverwrite: boolean,
): Promise<PreparedOutputs> => {
  if (!outs || outs.length === 0 || !saveDir) {
    return { outs, reservationIds: [] };
  }
  const finalOuts: string[] = [];
  const reservationIds: string[] = [];
  for (const out of outs) {
    if (!out) {
      finalOuts.push('');
      reservationIds.push('');
      continue;
    }
    const finalOut = allowOverwrite
      ? out
      : await pickAvailableOutputName(out, async (candidate) =>
          (await findBtOutputConflict(saveDir, candidate, false)) !== null,
        );
    finalOuts.push(finalOut);
    reservationIds.push(
      reserveBtOutput({
        gid: `pending:${finalOut}`,
        finalPath: path.join(saveDir, finalOut),
        infoHash: '',
        multiFile: false,
      }),
    );
  }
  return { outs: finalOuts, reservationIds };
};

/**
 * 添加URI下载任务
 * 支持HTTP/HTTPS、FTP、磁力链接等多种协议
 */
export default async function addUriTask({
  requestBody,
}: AddUriTaskProps): Promise<string[]> {
  const request = requestBody.body as AddUriTaskRequest;
  const { duplicatePolicy } = request;
  try {
    if (request.options) {
      normalizeSeedOptionValues(request.options);
    }
  } catch (error) {
    if (error instanceof SeedTargetError) {
      throw new Error(error.message);
    }
    throw error;
  }
  // 日志只记录数量，避免链接中的签名参数泄露
  aria2Logger.info('[Aria2-Server] 添加URI任务:', {
    uriCount: request.uris.length,
    outCount: request.outs?.length ?? 0,
    optionKeys: Object.keys(request.options ?? {}),
  });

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
  // 创建任务前钩子失败不阻断下载，仅使用原始请求继续
  const pluginResult = await applyBeforeCreatePluginHooks({
    taskType: 'uri',
    uris: request.uris,
    outs: request.outs,
    saveDir: resolveSaveDir(request.options),
    options: request.options,
  });
  const { uris, outs, saveDir } = pluginResult.request;
  const safeOuts = sanitizeOutputNames(outs);
  const allowOverwrite =
    pluginResult.request.options?.['allow-overwrite'] === 'true';
  const options = saveDir
    ? { ...(pluginResult.request.options ?? {}), dir: saveDir }
    : pluginResult.request.options;
  const effectiveOptions =
    allowOverwrite && options
      ? { ...options, 'auto-file-renaming': 'false' }
      : options;
  if (pluginResult.appliedPlugins.length > 0) {
    aria2Logger.info('[Aria2-Server] 下载插件已应用:', {
      plugins: pluginResult.appliedPlugins,
      errorCount: pluginResult.errors.length,
    });
  }
  const magnetUris = uris.filter((uri: string) =>
    /^magnet:\?/i.test(uri.trim()),
  );
  const directEntries = uris
    .map((uri, index) => ({ uri, index }))
    .filter(({ uri }) => !/^magnet:\?/i.test(uri.trim()));
  const directUris = directEntries.map(({ uri }) => uri);
  const passthroughUris: string[] = [];
  const result: string[] = [];

  // 磁力链接走两阶段元数据流程，普通链接保持既有 addUri 行为
  for (const magnet of magnetUris) {
    const submitted = await getMagnetMetadataManager().submit({
      magnetUri: magnet,
      saveDir,
      options,
      duplicatePolicy,
    });
    if (submitted.kind === 'passthrough') {
      passthroughUris.push(magnet);
      continue;
    }
    result.push(submitted.gid);
  }

  const pendingUris = [...directUris, ...passthroughUris];
  const pendingOuts = safeOuts
    ? [
        ...directEntries.map(({ index }) => safeOuts[index] ?? ''),
        ...passthroughUris.map(() => ''),
      ]
    : undefined;
  if (pendingUris.length > 0) {
    const gids = await withBtOutputAdmission([saveDir], async () => {
      await assertNoBtStorageOperationOverlap([saveDir]);
      const prepared = await prepareOutputs(
        saveDir,
        pendingOuts,
        allowOverwrite,
      );
      try {
        const added = await engine.addUri({
          uris: pendingUris,
          outs: prepared.outs,
          options: effectiveOptions,
        });
        added.forEach((gid, index) => {
          const reservationId = prepared.reservationIds[index];
          if (gid && reservationId) {
            attachBtOutputGid(reservationId, gid);
          }
        });
        return added;
      } catch (error) {
        prepared.reservationIds.forEach((id) => {
          if (id) {
            releaseBtOutputReservation(id);
          }
        });
        throw error;
      }
    });
    result.push(...gids);
  }

  // 缓存任务原始 URI，完成任务后引擎可能不再返回 URI
  if (result.length > 0) {
    getAria2HistoryStore().upsertTaskUris(
      result.map((gid, index) => ({
        gid,
        uris: result.length === uris.length ? [uris[index]] : uris,
      })),
    );
  }

  rememberDirectory(saveDir);
  aria2Logger.info('[Aria2-Server] URI任务添加完成', {
    count: result.length,
  });

  return result;
}
