import { LogicFuncProps } from '../../../../router';
import { ComposeTaskConfig } from '../../../../types/video/compose';
import { ComposeTaskConfigModel } from '../../../../store/video/compose/taskConfig';

type EditProps = LogicFuncProps<ComposeTaskConfig, Partial<ComposeTaskConfig>>;

export default async function (requestData: EditProps): Promise<ComposeTaskConfig> {
  const {
    requestBody: { body },
  } = requestData;
  const next = ComposeTaskConfigModel.edit(body || {});
  return next;
}

