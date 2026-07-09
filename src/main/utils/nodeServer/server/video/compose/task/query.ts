import { LogicFuncProps } from '../../../../router';
import { ComposeTask } from '../../../../types/video/compose';
import { ComposeTaskListModel } from '../../../../store/video/compose/taskList';
import { VideoTaskStatus } from '../../../../types/video/taskStatus';

export type ComposeTaskQueryRequest = { status?: VideoTaskStatus };
export type ComposeTaskQueryResponse = { list: ComposeTask[]; total: number };

type QueryProps = LogicFuncProps<ComposeTaskQueryResponse, ComposeTaskQueryRequest>;

export default async function (requestData: QueryProps): Promise<ComposeTaskQueryResponse> {
  const {
    requestBody: { body },
  } = requestData;
  const status = body?.status;
  const list = await ComposeTaskListModel.queryAll(status);
  return { list, total: list.length };
}

