import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

type ForcePauseAllTaskProps = LogicFuncProps<void, string>;

/**
 * 强制暂停所有任务
 */
export default async function forcePauseAllTask(_props: ForcePauseAllTaskProps): Promise<string> {
  aria2Logger.info('[Aria2-Server] 强制暂停所有任务');
  
  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }
  
  // 强制暂停所有任务
  const result = await Aria2Application.engineClient.forcePauseAllTask();
  
  aria2Logger.info('[Aria2-Server] 强制暂停所有任务成功');
  
  return result;
}