import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

type PauseAllTaskProps = LogicFuncProps<void, string>;

/**
 * 暂停所有任务
 */
export default async function pauseAllTask(_props: PauseAllTaskProps): Promise<string> {
  aria2Logger.info('[Aria2-Server] 暂停所有任务');
  
  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }
  
  // 暂停所有任务
  const result = await Aria2Application.engineClient.pauseAllTask();
  
  aria2Logger.info('[Aria2-Server] 暂停所有任务成功');
  
  return result;
}