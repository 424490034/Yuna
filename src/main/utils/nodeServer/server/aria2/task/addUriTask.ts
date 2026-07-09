import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 添加URI任务请求参数
 */
export interface AddUriTaskRequest {
  uris: string[];
  outs?: string[];
  options?: Record<string, string>;
}

type AddUriTaskProps = LogicFuncProps<AddUriTaskRequest, string[]>;

/**
 * 添加URI下载任务
 * 支持HTTP/HTTPS、FTP、磁力链接等多种协议
 */
export default async function addUriTask({
  requestBody,
}: AddUriTaskProps): Promise<string[]> {
  const { uris, outs, options } = requestBody.body;
  aria2Logger.info('[Aria2-Server] 添加URI任务:', { uris, outs, options });
  
  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }
  
  // 添加URI任务
  const result = await Aria2Application.engineClient.addUri({
    uris,
    outs,
    options,
  });
  
  aria2Logger.info('[Aria2-Server] URI任务添加成功');
  
  return result;
}