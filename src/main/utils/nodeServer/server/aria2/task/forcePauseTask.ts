import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 强制暂停任务请求参数
 */
export interface ForcePauseTaskRequest {
  gid: string; // 任务ID
}

type ForcePauseTaskProps = LogicFuncProps<ForcePauseTaskRequest, string>;

/**
 * 强制暂停任务
 */
export default async function forcePauseTask({
  source: _source,
  requestBody,
  responseBody: _responseBody,
}: ForcePauseTaskProps): Promise<string> {
  const { gid } = requestBody.body;
  aria2Logger.info('[Aria2-Server] 强制暂停任务:', { gid });
  
  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }
  
  // 强制暂停任务
  const result = await Aria2Application.engineClient.forcePauseTask({ gid });
  
  aria2Logger.info('[Aria2-Server] 强制暂停任务成功');
  
  return result;
}