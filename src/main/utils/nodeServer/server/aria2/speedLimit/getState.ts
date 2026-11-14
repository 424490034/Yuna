import type { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import type { SpeedLimitState } from '../../../../aria2/speedLimit';

type GetSpeedLimitStateProps = LogicFuncProps<
  Record<string, never>,
  SpeedLimitState
>;

/**
 * 读取限速状态
 * @returns 限速状态
 */
export default async function getSpeedLimitState(
  _props: GetSpeedLimitStateProps,
): Promise<SpeedLimitState> {
  return Aria2Application.getSpeedLimitState();
}
