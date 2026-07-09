import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 获取任务URI列表请求参数
 */
export interface GetTaskUrisRequest {
  gid: string;
}

/**
 * URI信息数据结构
 */
export interface UriInfo {
  uri: string;
  status: string;
}

type GetTaskUrisProps = LogicFuncProps<GetTaskUrisRequest, UriInfo[][]>;

/**
 * 获取任务URI列表
 * 获取指定GID任务的URI列表信息
 */
export default async function getTaskUris({
  source: _source,
  requestBody,
  responseBody: _responseBody,
}: GetTaskUrisProps): Promise<UriInfo[][]> {
  const { gid } = requestBody.body;
  aria2Logger.info('[Aria2-Server] 获取任务URI列表:', gid);
  
  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }
  
  // 获取任务URI列表
  const result = await Aria2Application.engineClient.getTaskUris({ gid });
  
  aria2Logger.info('[Aria2-Server] 获取任务URI列表成功');
  
  return result;
}