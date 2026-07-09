import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';
import type { DreamingStatus, DreamDiary } from '../types/dreaming';

/* 获取梦境系统状态 */
export const useDreamingStatus = () =>
  useRequest<DreamingStatus>({
    url: NodeIPCServerUrl.OpenClawDreamingStatus,
    method: 'post',
  });

/* 获取梦境日记 */
export const useDreamDiary = () =>
  useRequest<DreamDiary>({
    url: NodeIPCServerUrl.OpenClawDreamingDiary,
    method: 'post',
  });

/* 切换梦境系统开关 */
export const useDreamingToggle = () =>
  useRequest<{ enabled: boolean }, { enabled: boolean }>(
    {
      url: NodeIPCServerUrl.OpenClawDreamingToggle,
      method: 'post',
    },
    { manual: true },
  );

/* 梦境操作类型 */
export type DreamAction = 'backfill' | 'dedupe' | 'repair' | 'resetDiary' | 'resetGrounded';

/* 梦境操作响应 */
interface DreamActionResponse {
  success: boolean;
  result?: unknown;
  error?: string;
}

/* 执行梦境操作（手动触发） */
export const useDreamingAction = () =>
  useRequest<DreamActionResponse, { action: DreamAction }>(
    {
      url: NodeIPCServerUrl.OpenClawDreamingAction,
      method: 'post',
    },
    { manual: true },
  );
