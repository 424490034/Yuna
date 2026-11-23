import type { LogicFuncProps } from '../../../router';
import { Aria2Monitor } from '../../../../aria2/monitor/Aria2Monitor';
import { probeSystemNotificationCapability } from '../../../../aria2/notice/systemNotificationCapabilityProbe';
import {
  buildSystemNotificationStatus,
  type SystemNotificationStatusResponse,
} from './systemNotificationStatusModel';

export type {
  SystemNotificationRuntimeState,
  SystemNotificationStatusResponse,
} from './systemNotificationStatusModel';

type SystemNotificationStatusProps = LogicFuncProps<
  Record<string, never>,
  SystemNotificationStatusResponse
>;

/**
 * 查询系统通知支持、授权与最近投递状态
 * @returns 系统通知状态
 */
export default async function getSystemNotificationStatus(
  _props: SystemNotificationStatusProps,
): Promise<SystemNotificationStatusResponse> {
  return buildSystemNotificationStatus(
    Aria2Monitor.getSystemNotificationRuntimeState(),
    probeSystemNotificationCapability,
  );
}
