import type { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import { getAria2HistoryStore } from '../../../../aria2/storage/Aria2HistoryStore';

/**
 * 清空活动请求参数
 */
export type ClearActivityRequest = Record<string, never>;

/**
 * 清空活动响应
 */
export interface ClearActivityResponse {
  /** 是否已清空 */
  cleared: boolean;
}

type ClearActivityProps = LogicFuncProps<
  ClearActivityRequest,
  ClearActivityResponse
>;

/**
 * 清空下载活动记录
 */
export default async function clearActivity(
  _props: ClearActivityProps,
): Promise<ClearActivityResponse> {
  aria2Logger.info('[Aria2-Server] 清空下载活动记录');
  getAria2HistoryStore().clearActivity();
  return { cleared: true };
}
