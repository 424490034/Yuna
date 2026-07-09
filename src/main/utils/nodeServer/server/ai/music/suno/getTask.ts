import { LogicFuncProps } from '../../../../router';
import { sunoMusicAgent } from '../../../../../ai/aiMusic/index';

export type SunoGetTaskRequest = {
  taskId: string;
};

export type SunoGetTaskResponse = unknown;

type SunoGetTaskProps = LogicFuncProps<SunoGetTaskResponse, SunoGetTaskRequest>;

// info getTask
export default async function (requestData: SunoGetTaskProps) {
  const {
    requestBody: {
      body: { taskId },
    },
  } = requestData;

  return await sunoMusicAgent.getTask(taskId);
}
