import { LogicFuncProps } from '../../../../router';
import { seedreamImageAgent } from '../../../../../ai/aiImage/index';

export type SeedreamGetTaskRequest = {
  taskId: string;
};

export type SeedreamGetTaskResponse = unknown;

type SeedreamGetTaskProps = LogicFuncProps<
  SeedreamGetTaskResponse,
  SeedreamGetTaskRequest
>;

// info getTask
export default async function (requestData: SeedreamGetTaskProps) {
  const {
    requestBody: {
      body: { taskId },
    },
  } = requestData;

  return await seedreamImageAgent.getTask(taskId);
}
