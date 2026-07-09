import { openFileInFolder } from '../../../../../ipcRenderer';
import { LogicFuncProps } from '../../../router';
import { ProjectEventTrack } from '../../../store/eventTrack/project';
import { BasicsProject } from '../../../store/project/basicsProject';
import { EventTrackActionTypes } from '../../../types/eventTrack/projectEventTrack';
import { OpenBasicsOrderRequest } from './openWeChats';

type OpenExplorerProps = LogicFuncProps<void, OpenBasicsOrderRequest>;

export default async function (requestData: OpenExplorerProps) {
  const {
    requestBody: {
      body: { projectLocalPath, projectId, isSelect },
    },
  } = requestData;

  try {
    // info 判断id 并 埋点
    if (projectId) {
      // info 进行数据埋点
      await ProjectEventTrack.add({
        projectId: projectId,
        actionType: EventTrackActionTypes.Explorer,
      });

      // info 根据项目id查询详情
      const detail = await BasicsProject.get(projectId);

      await openFileInFolder(
        detail.projectLocalPath.replaceAll('/', '\\'),
        isSelect,
      );

      return;
    }

    await openFileInFolder(projectLocalPath.replaceAll('/', '\\'), isSelect);

    return 'success';
  } catch {
    return;
  }
}
