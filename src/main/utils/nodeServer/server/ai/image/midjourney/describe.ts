import { LogicFuncProps } from '../../../../router';
import { midjourneyImageAgent } from '../../../../../ai/aiImage/index';

export type MJDescribeRequest = {
  base64: string;
};

export type MJDescribeResponse = unknown;

type MJDescribeProps = LogicFuncProps<MJDescribeResponse, MJDescribeRequest>;

// info describe
export default async function (requestData: MJDescribeProps) {
  const {
    requestBody: { body },
  } = requestData;

  return await midjourneyImageAgent.describe(body.base64);
}
