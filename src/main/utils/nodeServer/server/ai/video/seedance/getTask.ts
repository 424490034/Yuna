import { LogicFuncProps } from '../../../../router';
import { seedanceVideoAgent } from '../../../../../ai/aiVideo/index';

export type SeedanceGetTaskRequest = {
  taskId: string;
};

export type SeedanceGetTaskResponse = unknown;

type SeedanceGetTaskProps = LogicFuncProps<
  SeedanceGetTaskResponse,
  SeedanceGetTaskRequest
>;

// info getTask
export default async function (requestData: SeedanceGetTaskProps) {
  const {
    requestBody: {
      body: { taskId },
    },
  } = requestData;

  return await seedanceVideoAgent.getTask(taskId);
}
