import { refreshTrayRegister } from '../../../../tray';
import { LogicFuncProps } from '../../../router';
import { ProjectControlModel } from '../../../store/project/control';
import { ProjectControl } from '../../../types/project/controlType';

export type ProjectControlEditRequest = Partial<ProjectControl>;

type ProjectControlProps = LogicFuncProps<void, ProjectControlEditRequest>;

export default async function (requestData: ProjectControlProps) {
  const {
    requestBody: { body },
  } = requestData;

  ProjectControlModel.update(body);

  // info 刷新托盘
  refreshTrayRegister();
  return 'success';
}
