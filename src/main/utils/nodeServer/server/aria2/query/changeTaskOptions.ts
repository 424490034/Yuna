import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 更改任务选项请求参数
 */
export interface ChangeTaskOptionsRequest {
  gid: string;
  options: Record<string, string>;
}

type ChangeTaskOptionsProps = LogicFuncProps<ChangeTaskOptionsRequest, string>;

/**
 * 更改任务选项
 * 更改指定GID任务的选项配置
 */
export default async function changeTaskOptions({
  source: _source,
  requestBody,
  responseBody: _responseBody,
}: ChangeTaskOptionsProps): Promise<string> {
  const { gid, options } = requestBody.body;
  aria2Logger.info('[Aria2-Server] 更改任务选项:', { gid, options });
  
  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }
  
  // 更改任务选项
  const result = await Aria2Application.engineClient.changeOption({
    gid,
    options
  });
  
  aria2Logger.info('[Aria2-Server] 更改任务选项成功');
  
  return result;
}