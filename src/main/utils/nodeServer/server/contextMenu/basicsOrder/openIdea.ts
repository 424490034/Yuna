import { LogicFuncProps } from '../../../router';
import { ProjectEventTrack } from '../../../store/eventTrack/project';
import { BasicsProject } from '../../../store/project/basicsProject';
import { ProjectControlModel } from '../../../store/project/control';
import { EventTrackActionTypes } from '../../../types/eventTrack/projectEventTrack';
import { openIdeaOrder } from '../../../utils/project/basicsOpenOrders/idea';
import { ContextMenuOpenBasicsOrderRequest } from './openWeChats';

type OpenBasicsOrderProps = LogicFuncProps<
  void,
  ContextMenuOpenBasicsOrderRequest
>;

export default async function (requestData: OpenBasicsOrderProps) {
  const {
    requestBody: {
      body: { projectId },
    },
  } = requestData;

  // info 判断id 并 埋点
  if (projectId) {
    // info 根据项目id查询详情
    const detail = await BasicsProject.get(projectId);

    if (detail) {
      // info 进行数据埋点
      await ProjectEventTrack.add({
        projectId: projectId,
        actionType: EventTrackActionTypes.Idea,
      });

      // info 拿取配置
      const controlConfig = ProjectControlModel.query();

      if (controlConfig.ideaPath) {
        openIdeaOrder(controlConfig.ideaPath, detail.projectLocalPath);

        return 'success';
      } else {
        throw '需要配置IntelliJ IDEA安装路径';
      }
    }
    throw '未查询到对应项目';
  }
  throw '项目id未传入';
}
