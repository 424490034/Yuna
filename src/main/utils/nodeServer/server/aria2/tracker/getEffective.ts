import type { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';

/** 有效 Tracker 查询响应 */
export interface GetEffectiveTrackersResponse {
  /** 当前生效的 Tracker */
  trackers: string[];
  /** 黑名单 Tracker */
  blacklist: string[];
}

type GetEffectiveTrackersProps = LogicFuncProps<
  Record<string, never>,
  GetEffectiveTrackersResponse
>;

/**
 * 解析 Tracker 字符串
 * @param value 原始配置
 * @returns Tracker 列表
 */
const parseTrackers = (value: unknown): string[] =>
  String(value ?? '')
    .split(/[\n,]+/)
    .map((item) => item.trim())
    .filter(Boolean);

/**
 * 获取有效 Tracker 与黑名单
 */
export default async function getEffectiveTrackers(
  _props: GetEffectiveTrackersProps,
): Promise<GetEffectiveTrackersResponse> {
  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }
  const options = await Aria2Application.engineClient.getGlobalOption();
  return {
    trackers: parseTrackers(options.btTracker),
    blacklist: parseTrackers(options.btExcludeTracker),
  };
}
