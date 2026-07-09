import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 全局统计信息数据结构
 */
export interface GlobalStats {
  downloadSpeed: string;
  uploadSpeed: string;
  numActive: string;
  numWaiting: string;
  numStopped: string;
  numStoppedTotal: string;
}

type GetGlobalStatsProps = LogicFuncProps<
  Record<string, never>,
  GlobalStats
>;

/**
 * 获取全局统计信息
 * 获取Aria2引擎的全局统计信息
 */
export default async function getGlobalStats(_props: GetGlobalStatsProps): Promise<GlobalStats> {
  aria2Logger.info('[Aria2-Server] 获取全局统计信息');

  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }

  // 获取全局统计信息
  const result = await Aria2Application.engineClient.getGlobalStat();

  aria2Logger.info('[Aria2-Server] 获取全局统计信息成功');
  
  return result;
}