import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 获取引擎状态请求参数
 */
export type GetEngineStatusRequest = Record<string, never>;

/**
 * 引擎状态数据结构
 */
export interface EngineStatus {
  isRunning: boolean;
  rpcReady: boolean;
  pid?: number;
  port?: number;
}

/**
 * 获取引擎状态
 * 获取Aria2引擎的运行状态
 */
export default async function getEngineStatus(): Promise<EngineStatus> {
  aria2Logger.info('[Aria2-Server] 获取引擎状态');
  
  // 检查引擎状态
  const isRunning = Aria2Application.isRunning();
  const rpcReady = isRunning
    ? await Aria2Application.checkEngineClientReady()
    : false;
  const engineStatus: EngineStatus = {
    isRunning,
    rpcReady,
    pid: isRunning ? Aria2Application.getPid() : undefined,
    port: isRunning ? Aria2Application.getPort() : undefined,
  };
  
  aria2Logger.info('[Aria2-Server] 获取引擎状态成功');
  
  return engineStatus;
}