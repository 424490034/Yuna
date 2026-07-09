import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 更改任务URI请求参数
 */
export interface ChangeTaskUriRequest {
  gid: string;
  fileIndex: number;
  delUris: string[];
  addUris: string[];
  position?: number;
}

type ChangeTaskUriProps = LogicFuncProps<ChangeTaskUriRequest, [number, number]>;

/**
 * 更改任务URI
 * 更改指定GID任务的URI列表
 */
export default async function changeTaskUri({
  source: _source,
  requestBody,
  responseBody: _responseBody,
}: ChangeTaskUriProps): Promise<[number, number]> {
  const { gid, fileIndex, delUris, addUris, position } = requestBody.body;
  aria2Logger.info('[Aria2-Server] 更改任务URI:', { gid, fileIndex, delUris, addUris, position });
  
  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }
  
  // 更改任务URI
  const result = await Aria2Application.engineClient.changeTaskUri({
    gid,
    fileIndex,
    delUris,
    addUris,
    position
  });
  
  aria2Logger.info('[Aria2-Server] 更改任务URI成功');
  
  return result;
}