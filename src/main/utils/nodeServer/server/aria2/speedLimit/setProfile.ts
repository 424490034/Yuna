import type { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import type {
  SpeedLimitSettingsPatch,
  SpeedLimitState,
} from '../../../../aria2/speedLimit';

/** 设置限速档位请求 */
export interface SetSpeedLimitProfileRequest {
  /** 限速补丁 */
  patch: SpeedLimitSettingsPatch;
}

type SetSpeedLimitProfileProps = LogicFuncProps<
  SetSpeedLimitProfileRequest,
  SpeedLimitState
>;

/**
 * 设置限速档位
 * @param props 请求
 * @returns 最新状态
 */
export default async function setSpeedLimitProfile({
  requestBody,
}: SetSpeedLimitProfileProps): Promise<SpeedLimitState> {
  return Aria2Application.setSpeedLimitProfile(requestBody.body.patch);
}
