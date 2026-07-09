import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 移除任务请求参数
 */
export interface RemoveTaskRequest {
  gid: string;
}

type RemoveTaskProps = LogicFuncProps<RemoveTaskRequest, string>;

/**
 * 移除下载任务
 * 移除指定GID的下载任务
 */
export default async function removeTask({
  source: _source,
  requestBody,
  responseBody: _responseBody,
}: RemoveTaskProps): Promise<string> {
  const { gid } = requestBody.body;
  aria2Logger.info('[Aria2-Server] 移除任务:', { gid });
  
  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }
  
  // 移除任务
  const result = await Aria2Application.engineClient.removeTask({ gid });
  
  aria2Logger.info('[Aria2-Server] 任务移除成功');
  
  return result;
}