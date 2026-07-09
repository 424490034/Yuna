import { LogicFuncProps } from '../../../../router';
import { klingVideoAgent } from '../../../../../ai/aiVideo/index';

export type KlingGetTaskRequest = {
  taskId: string;
};

export type KlingGetTaskResponse = unknown;

type KlingGetTaskProps = LogicFuncProps<
  KlingGetTaskResponse,
  KlingGetTaskRequest
>;

// info getTask
export default async function (requestData: KlingGetTaskProps) {
  const {
    requestBody: {
      body: { taskId },
    },
  } = requestData;

  return await klingVideoAgent.getTask(taskId);
}
