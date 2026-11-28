import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';
import { getTaskSourceRegistry } from '../../../../aria2/taskSourceRegistry';

/**
 * 移除任务结果请求参数
 */
export interface RemoveTaskResultRequest {
  gid: string;
}

type RemoveTaskResultProps = LogicFuncProps<RemoveTaskResultRequest, string>;

/**
 * 移除任务结果
 * 移除指定GID的已完成/错误/已移除的下载任务结果
 */
export default async function removeTaskResult({
  source: _source,
  requestBody,
  responseBody: _responseBody,
}: RemoveTaskResultProps): Promise<string> {
  const { gid } = requestBody.body;
  aria2Logger.info('[Aria2-Server] 移除任务结果:', gid);
  
  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }
  
  // 移除任务结果
  const result = await Aria2Application.engineClient.removeTaskResult(gid);
  getTaskSourceRegistry().forget(gid);
  
  aria2Logger.info('[Aria2-Server] 移除任务结果成功');
  
  return result;
}