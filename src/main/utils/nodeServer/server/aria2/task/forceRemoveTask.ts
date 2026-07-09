import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 强制删除任务请求参数
 */
export interface ForceRemoveTaskRequest {
  gid: string; // 任务ID
}

type ForceRemoveTaskProps = LogicFuncProps<ForceRemoveTaskRequest, string>;

/**
 * 强制删除任务
 */
export default async function forceRemoveTask({
  source: _source,
  requestBody,
  responseBody: _responseBody,
}: ForceRemoveTaskProps): Promise<string> {
  const { gid } = requestBody.body;
  aria2Logger.info('[Aria2-Server] 强制删除任务:', { gid });
  
  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }
  
  // 强制删除任务
  const result = await Aria2Application.engineClient.forceRemoveTask({ gid });
  
  aria2Logger.info('[Aria2-Server] 强制删除任务成功');
  
  return result;
}