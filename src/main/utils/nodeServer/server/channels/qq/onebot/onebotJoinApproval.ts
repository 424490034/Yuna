/**
 * onebotJoinApproval：入群与加好友请求自动审批决策。
 *
 * 仅在运营玩法 joinApproval 开启时自动同意，其余请求保持忽略。
 */

import type { OneBotEventFrame } from './onebotProtocol';
import type { OneBotConfig } from '../onebot.types';
import { resolveFeatureAccess } from './onebotFeatureGateCore';

/** 审批动作 */
export type OneBotJoinApprovalAction =
  | { action: 'approve-group'; flag: string; subType: string }
  | { action: 'approve-friend'; flag: string }
  | { action: 'ignore'; reason: string };

/** 根据请求帧决定是否自动同意 */
export function decideJoinApproval(
  frame: OneBotEventFrame,
  config: OneBotConfig,
): OneBotJoinApprovalAction {
  const access = resolveFeatureAccess(config, 'member', 'operations.joinApproval');
  if (!access.allowed) {
    return { action: 'ignore', reason: '入群审批未开启' };
  }
  const flag = frame.flag;
  if (typeof flag !== 'string' || !flag.trim()) {
    return { action: 'ignore', reason: '缺少请求 flag' };
  }
  if (frame.request_type === 'group') {
    if (typeof frame.group_id !== 'number') {
      return { action: 'ignore', reason: '缺少群号' };
    }
    return {
      action: 'approve-group',
      flag: flag.trim(),
      subType: typeof frame.sub_type === 'string' ? frame.sub_type : 'add',
    };
  }
  if (frame.request_type === 'friend') {
    return { action: 'approve-friend', flag: flag.trim() };
  }
  return { action: 'ignore', reason: '非入群或加好友请求' };
}
