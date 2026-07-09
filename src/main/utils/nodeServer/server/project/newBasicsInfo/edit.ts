import { NewProjectBasicsConfigFormValues } from '../../../../../../renderer/src/features/project/pages/OverviewPage/components/board/components/CreateProject/components/NewProject/consts/form';
import { refreshTrayRegister } from '../../../../tray';
import { LogicFuncProps } from '../../../router';
import { ProjectEventTrack } from '../../../store/eventTrack/project';
import { BasicsProject } from '../../../store/project/basicsProject';
import { EventTrackActionTypes } from '../../../types/eventTrack/projectEventTrack';

export type EditProjectRequest = {
  id: number;
  projectData: NewProjectBasicsConfigFormValues;
};

type EditProjectProps = LogicFuncProps<void, EditProjectRequest>;

export default async function (requestData: EditProjectProps) {
  const {
    requestBody: {
      body: { id, projectData },
    },
  } = requestData;

  // info 进行数据埋点
  await ProjectEventTrack.add({
    projectId: id,
    actionType: EventTrackActionTypes.Update,
  });

  // info 数据修改
  await BasicsProject.editProject(id, projectData);

  // info 刷新托盘
  refreshTrayRegister();

  return 'success';
}
