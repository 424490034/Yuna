import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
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
  const directory = typeof options?.dir === 'string' ? options.dir : '';
  const result = await withBtOutputAdmission([directory], async () => {
    await assertNoBtStorageOperationOverlap([directory]);
    return client.addMetalink({ metalink, options });
  });

  aria2Logger.info('[Aria2-Server] Metalink任务添加成功');
  return result;
}
