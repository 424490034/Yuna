import { LogicFuncProps } from '../../../../router';
import { veoVideoAgent } from '../../../../../ai/aiVideo/index';

export type VeoGetTaskRequest = {
  taskId: string;
};

export type VeoGetTaskResponse = unknown;

type VeoGetTaskProps = LogicFuncProps<VeoGetTaskResponse, VeoGetTaskRequest>;

// info getTask
export default async function (requestData: VeoGetTaskProps) {
  const {
    requestBody: {
      body: { taskId },
    },
  } = requestData;

  return await veoVideoAgent.getTask(taskId);
}
