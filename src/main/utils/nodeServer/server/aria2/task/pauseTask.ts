import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 暂停任务请求参数
 */
export interface PauseTaskRequest {
  gid: string;
}

type PauseTaskProps = LogicFuncProps<PauseTaskRequest, string>;

/**
 * 暂停下载任务
 * 暂停指定GID的下载任务
 */
export default async function pauseTask({
  source: _source,
  requestBody,
  responseBody: _responseBody,
}: PauseTaskProps): Promise<string> {
  const { gid } = requestBody.body;
  aria2Logger.info('[Aria2-Server] 暂停任务:', { gid });
  
  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }
  
  // 暂停任务
  const result = await Aria2Application.engineClient.pauseTask({ gid });
  
  aria2Logger.info('[Aria2-Server] 任务暂停成功');
  
  return result;
}