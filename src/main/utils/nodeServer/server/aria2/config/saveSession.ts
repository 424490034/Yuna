import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

type SaveSessionProps = LogicFuncProps<Record<string, never>, string>;

/**
 * 保存会话
 * 保存当前会话到文件
 */
export default async function saveSession(_props: SaveSessionProps): Promise<string> {
  aria2Logger.info('[Aria2-Server] 保存会话');
  
  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }
  
  // 保存会话
  const result = await Aria2Application.engineClient.saveSession();
  
  aria2Logger.info('[Aria2-Server] 保存会话成功');
  
  return result;
}