import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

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
  const { metalink, options } = requestBody.body;
  aria2Logger.info('[Aria2-Server] 添加Metalink任务:', { metalink: '***', options });
  
  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }
  
  // 添加Metalink任务
  const result = await Aria2Application.engineClient.addMetalink({
    metalink,
    options,
  });
  
  aria2Logger.info('[Aria2-Server] Metalink任务添加成功');
  
  return result;
}