import { LogicFuncProps } from '../../../../router';
import { sunoMusicAgent } from '../../../../../ai/aiMusic/index';

export type SunoFetchTasksRequest = {
  taskIds: string[];
};

export type SunoFetchTasksResponse = unknown;

type SunoFetchTasksProps = LogicFuncProps<
  SunoFetchTasksResponse,
  SunoFetchTasksRequest
>;

// info fetchTasks
export default async function (requestData: SunoFetchTasksProps) {
  const {
    requestBody: {
      body: { taskIds },
    },
  } = requestData;

  return await sunoMusicAgent.fetchTasks(taskIds);
}
