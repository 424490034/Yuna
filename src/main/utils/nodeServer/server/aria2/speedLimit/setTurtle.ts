import type { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import type { SpeedLimitState, TurtleState } from '../../../../aria2/speedLimit';

/** 设置低速模式请求 */
export interface SetSpeedLimitTurtleRequest {
  /** 低速模式 */
  turtle: TurtleState;
}

type SetSpeedLimitTurtleProps = LogicFuncProps<
  SetSpeedLimitTurtleRequest,
  SpeedLimitState
>;

/**
 * 设置低速模式
 * @param props 请求
 * @returns 最新状态
 */
export default async function setSpeedLimitTurtle({
  requestBody,
}: SetSpeedLimitTurtleProps): Promise<SpeedLimitState> {
  return Aria2Application.setSpeedLimitTurtle(requestBody.body.turtle);
}
