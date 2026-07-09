import {
  midjourneyImageAgent,
  MJActionOptions,
} from '../../../../../ai/aiImage';
import { LogicFuncProps } from '../../../../router';

export type MJActionRequest = MJActionOptions;

export type MJActionResponse = unknown;

type MJActionProps = LogicFuncProps<MJActionResponse, MJActionRequest>;

// info action
export default async function (requestData: MJActionProps) {
  const {
    requestBody: { body },
  } = requestData;

  return await midjourneyImageAgent.action(body);
}
