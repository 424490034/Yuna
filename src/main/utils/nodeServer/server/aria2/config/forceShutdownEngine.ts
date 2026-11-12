/* eslint-disable @typescript-eslint/no-empty-object-type */
import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 强制关闭引擎请求参数
 */
export interface ForceShutdownEngineRequest {
  // 暂无特定参数
}

type ForceShutdownEngineProps = LogicFuncProps<ForceShutdownEngineRequest, string>;

/**
 * 强制关闭引擎
 * 强制关闭Aria2引擎，不等待正在进行的下载完成
 */
export default async function forceShutdownEngine(_props: ForceShutdownEngineProps): Promise<string> {
  aria2Logger.info('[Aria2-Server] 强制关闭引擎');
  
  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }
  
  // 强制关闭引擎
  const result = await Aria2Application.engineClient.forceShutdown();
  Aria2Application.stopDownloadNotice();
  
  aria2Logger.info('[Aria2-Server] 强制关闭引擎成功');
  
  return result;
}