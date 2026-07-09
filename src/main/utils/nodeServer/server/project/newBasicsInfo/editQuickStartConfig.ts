import { PackageJson } from '../../../../../../renderer/src/types';
import { refreshTrayRegister } from '../../../../tray';
import { LogicFuncProps } from '../../../router';
import { ProjectEventTrack } from '../../../store/eventTrack/project';
import { BasicsProject } from '../../../store/project/basicsProject';
import { EventTrackActionTypes } from '../../../types/eventTrack/projectEventTrack';
import { QuickStart } from '../../../types/project/basicsTypes';

export type EditQuickStartConfigRequest = {
  id: number;
  quickStartList: QuickStart[];
};

type EditQuickStartConfigProps = LogicFuncProps<
  PackageJson,
  EditQuickStartConfigRequest
>;

export default async function (requestData: EditQuickStartConfigProps) {
  const {
    requestBody: {
      body: { id, quickStartList },
    },
  } = requestData;

  // info 根据项目id查询详情
  const detail = await BasicsProject.get(id);

  if (detail) {
    // info 进行数据埋点
    ProjectEventTrack.add({
      projectId: id,
      actionType: EventTrackActionTypes.CustomOrder,
    });

    await BasicsProject.updateQuickStartList(id, quickStartList);

    // info 刷新托盘
    refreshTrayRegister();
    return 'success';
  } else {
    return '未查询到详细项目';
  }
}
