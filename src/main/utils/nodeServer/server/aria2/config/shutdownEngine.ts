import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 关闭引擎请求参数
 */
export type ShutdownEngineRequest = Record<string, never>;

type ShutdownEngineProps = LogicFuncProps<ShutdownEngineRequest, string>;

/**
 * 关闭引擎
 * 优雅地关闭Aria2引擎
 */
export default async function shutdownEngine(
  _props: ShutdownEngineProps,
): Promise<string> {
  aria2Logger.info('[Aria2-Server] 关闭引擎');
  
  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }
  
  // 关闭引擎
  const result = await Aria2Application.engineClient.shutdown();
  Aria2Application.stopDownloadNotice();
  
  aria2Logger.info('[Aria2-Server] 关闭引擎成功');
  
  return result;
}