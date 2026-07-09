import { refreshTrayRegister } from '../../../../tray';
import { LogicFuncProps } from '../../../router';
import { BasicsProject } from '../../../store/project/basicsProject';
import { SwitchStatus } from '../../../types';

export type ProjectTopRequest = {
  id: number;
  isTop: SwitchStatus;
};

type ProjectTopProps = LogicFuncProps<void, ProjectTopRequest>;

export default async function (requestData: ProjectTopProps) {
  const {
    requestBody: {
      body: { id, isTop },
    },
  } = requestData;

  // info 数据修改
  await BasicsProject.editProjectTop(id, isTop === SwitchStatus.On ? 1 : 0);

  // info 刷新托盘
  refreshTrayRegister();

  return 'success';
}
