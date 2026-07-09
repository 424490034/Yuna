import { LogicFuncProps } from '../../../router';
import { ProjectEventTrack } from '../../../store/eventTrack/project';
import { BasicsProject } from '../../../store/project/basicsProject';
import { ProjectControlModel } from '../../../store/project/control';
import { EventTrackActionTypes } from '../../../types/eventTrack/projectEventTrack';
import { openWeChatOrder } from '../../../utils/project/basicsOpenOrders/weChat';

export type OpenBasicsOrderRequest = {
  projectLocalPath: string;
  projectId?: number;
  isSelect?: boolean;
  order?: string;
};

type OpenBasicsOrderProps = LogicFuncProps<void, OpenBasicsOrderRequest>;

export default async function (requestData: OpenBasicsOrderProps) {
  const {
    requestBody: {
      body: { projectLocalPath, projectId },
    },
  } = requestData;

  // info 判断id 并 埋点
  if (projectId) {
    // info 进行数据埋点
    await ProjectEventTrack.add({
      projectId: projectId,
      actionType: EventTrackActionTypes.WeChats,
    });
  }

  // info 拿取配置
  const controlConfig = ProjectControlModel.query();

  if (controlConfig.weChatInstallPath) {
    if (projectId) {
      // info 根据项目id查询详情
      const detail = await BasicsProject.get(projectId);

      openWeChatOrder(controlConfig.weChatInstallPath, detail.projectLocalPath);

      return;
    }

    openWeChatOrder(controlConfig.weChatInstallPath, projectLocalPath);
    return 'success';
  } else {
    throw '需要配置微信开发者工具bin安装路径';
  }
}
