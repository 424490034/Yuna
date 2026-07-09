import { LogicFuncProps } from '../../../../router';
import { ComposeTaskListModel } from '../../../../store/video/compose/taskList';

export type ComposeTaskDelRequest = { id: string };

type DelProps = LogicFuncProps<void, ComposeTaskDelRequest>;

export default async function (requestData: DelProps) {
  const {
    requestBody: { body },
  } = requestData;
  if (!body?.id) throw '参数错误';
  await ComposeTaskListModel.del(body.id);
  return 'success';
}

