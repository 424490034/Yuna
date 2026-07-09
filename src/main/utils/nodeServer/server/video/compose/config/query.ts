import { LogicFuncProps } from '../../../../router';
import { ComposeTaskConfig } from '../../../../types/video/compose';
import { ComposeTaskConfigModel } from '../../../../store/video/compose/taskConfig';

type QueryProps = LogicFuncProps<ComposeTaskConfig, void>;

export default async function (_requestData: QueryProps): Promise<ComposeTaskConfig> {
  const data = await ComposeTaskConfigModel.query();
  return data;
}

