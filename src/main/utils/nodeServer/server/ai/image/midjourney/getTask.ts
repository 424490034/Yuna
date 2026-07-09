import { LogicFuncProps } from '../../../../router';
import { midjourneyImageAgent } from '../../../../../ai/aiImage/index';

export type MJGetTaskRequest = {
  taskId: string;
};

export type MJGetTaskResponse = unknown;

type MJGetTaskProps = LogicFuncProps<MJGetTaskResponse, MJGetTaskRequest>;

// info getTask
export default async function (requestData: MJGetTaskProps) {
  const {
    requestBody: {
      body: { taskId },
    },
  } = requestData;

  return await midjourneyImageAgent.fetchTask(taskId);
}
