import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 更改任务位置请求参数
 */
export interface ChangeTaskPositionRequest {
  gid: string;
  pos: number;
  how: 'POS_SET' | 'POS_CUR' | 'POS_END';
}

type ChangeTaskPositionProps = LogicFuncProps<ChangeTaskPositionRequest, number>;

/**
 * 更改任务位置
 * 更改指定GID任务在队列中的位置
 */
export default async function changeTaskPosition({
  source: _source,
  requestBody,
  responseBody: _responseBody,
}: ChangeTaskPositionProps): Promise<number> {
  const { gid, pos, how } = requestBody.body;
  aria2Logger.info('[Aria2-Server] 更改任务位置:', { gid, pos, how });
  
  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }
  
  // 更改任务位置
  const result = await Aria2Application.engineClient.changeTaskPosition({ gid, pos, how });
  
  aria2Logger.info('[Aria2-Server] 更改任务位置成功');
  
  return result;
}