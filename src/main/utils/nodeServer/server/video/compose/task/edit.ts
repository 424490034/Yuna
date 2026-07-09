import { LogicFuncProps } from '../../../../router';
import { ComposeTask } from '../../../../types/video/compose';
import { ComposeTaskListModel } from '../../../../store/video/compose/taskList';

export type ComposeTaskEditRequest = Partial<Omit<ComposeTask, 'id'>> & { id: string };

type EditProps = LogicFuncProps<void, ComposeTaskEditRequest>;

export default async function (requestData: EditProps) {
  const {
    requestBody: { body },
  } = requestData;
  if (!body?.id) throw '参数错误';
  await ComposeTaskListModel.edit(body.id, body);
  return 'success';
}

