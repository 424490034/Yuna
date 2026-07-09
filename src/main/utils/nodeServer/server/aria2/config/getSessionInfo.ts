import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 获取会话信息请求参数
 */
export type GetSessionInfoRequest = Record<string, never>;

/**
 * 会话信息数据结构
 */
export interface SessionInfo {
  sessionId: string;
}

type GetSessionInfoProps = LogicFuncProps<GetSessionInfoRequest, SessionInfo>;

/**
 * 获取会话信息
 * 获取当前Aria2会话信息
 */
export default async function getSessionInfo(
  _props: GetSessionInfoProps,
): Promise<SessionInfo> {
  aria2Logger.info('[Aria2-Server] 获取会话信息');
  
  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }
  
  // 获取会话信息
  const result = await Aria2Application.engineClient.getSessionInfo();
  
  aria2Logger.info('[Aria2-Server] 获取会话信息成功');
  
  return result;
}