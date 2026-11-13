import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { applyBeforeCreatePluginHooks } from '../../../../downloadPlugins';
import type { DownloadPluginOptions } from '../../../../downloadPlugins/types';
import { aria2Logger } from '../../../../logger';
import { assertNoBtStorageOperationOverlap } from '../../../../aria2/task/btOutputConflict';
import { withBtOutputAdmission } from '../../../../aria2/task/btOutputReservation';

/**
 * 添加Metalink任务请求参数
 */
export interface AddMetalinkTaskRequest {
  metalink: string; // Base64编码的Metalink文件内容
  options?: Record<string, string>;
}

type AddMetalinkTaskProps = LogicFuncProps<AddMetalinkTaskRequest, string[]>;

/**
 * 转换插件引擎选项为 Metalink 选项
 * @param options 插件引擎选项
 * @returns Metalink 选项
 */
const toMetalinkOptions = (
  options: DownloadPluginOptions | undefined,
): Record<string, string> => {
  const result: Record<string, string> = {};
  Object.entries(options ?? {}).forEach(([key, value]) => {
    if (typeof value === 'string') {
      result[key] = value;
    } else if (Array.isArray(value)) {
      result[key] = value.join('\n');
    }
  });
  return result;
};

/**
 * 添加Metalink下载任务
 * 支持Metalink元数据文件下载
 */
export default async function addMetalinkTask({
  requestBody,
}: AddMetalinkTaskProps): Promise<string[]> {
  const { metalink, options } = requestBody.body as AddMetalinkTaskRequest;
  aria2Logger.info('[Aria2-Server] 添加Metalink任务:', {
    metalink: '***',
    optionKeys: Object.keys(options ?? {}),
  });

  const client = Aria2Application.engineClient;
  if (!client) {
    throw new Error('Aria2引擎客户端未初始化');
  }
  // 创建任务前钩子失败不阻断下载，仅使用原始请求继续
  const pluginResult = await applyBeforeCreatePluginHooks({
    taskType: 'metalink',
    uris: [],
    saveDir: typeof options?.dir === 'string' ? options.dir : '',
    options: options ? { ...options } : undefined,
  });
  const nextOptions = toMetalinkOptions(pluginResult.request.options);
  if (pluginResult.request.saveDir) {
    nextOptions.dir = pluginResult.request.saveDir;
  }
  const directory = nextOptions.dir ?? '';
  const result = await withBtOutputAdmission([directory], async () => {
    await assertNoBtStorageOperationOverlap([directory]);
    return client.addMetalink({ metalink, options: nextOptions });
  });

  aria2Logger.info('[Aria2-Server] Metalink任务添加成功');
  return result;
}
