import { fluxImageAgent } from '../../../../../ai/aiImage';
import { LogicFuncProps } from '../../../../router';

export type FluxGetTaskRequest = {
  taskId: string;
};

export type FluxGetTaskResponse = unknown;

type FluxGetTaskProps = LogicFuncProps<FluxGetTaskResponse, FluxGetTaskRequest>;

// info getTask
export default async function (requestData: FluxGetTaskProps) {
  const {
    requestBody: {
      body: { taskId },
    },
  } = requestData;

  return await fluxImageAgent.getTask(taskId);
}
