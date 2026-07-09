/* eslint-disable @typescript-eslint/no-empty-object-type */
import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 清除任务结果请求参数
 */
export interface PurgeTaskResultRequest {
  // 暂无特定参数
}

type PurgeTaskResultProps = LogicFuncProps<PurgeTaskResultRequest, string>;

/**
 * 清除任务结果
 * 清除所有已完成/错误/已移除的下载任务结果
 */
export default async function purgeTaskResult(_props: PurgeTaskResultProps): Promise<string> {
  aria2Logger.info('[Aria2-Server] 清除任务结果');
  
  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }
  
  // 清除任务结果
  const result = await Aria2Application.engineClient.purgeTaskResult();
  
  aria2Logger.info('[Aria2-Server] 清除任务结果成功');
  
  return result;
}