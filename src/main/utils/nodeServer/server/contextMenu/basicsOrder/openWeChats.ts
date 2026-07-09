import { isExistFolder } from '../../../../node/utils';
import { LogicFuncProps } from '../../../router';
import { ProjectEventTrack } from '../../../store/eventTrack/project';
import { BasicsProject } from '../../../store/project/basicsProject';
import { ProjectControlModel } from '../../../store/project/control';
import { EventTrackActionTypes } from '../../../types/eventTrack/projectEventTrack';
import { openWeChatOrder } from '../../../utils/project/basicsOpenOrders/weChat';

export type ContextMenuOpenBasicsOrderRequest = {
  projectId?: number;
};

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
        actionType: EventTrackActionTypes.WeChats,
      });

      // info 拿取配置
      const controlConfig = ProjectControlModel.query();

      if (controlConfig.weChatInstallPath) {
        const isHave = await isExistFolder(controlConfig.weChatInstallPath);

        if (!isHave) {
          throw '未查询到微信开发者工具bin路径';
        }

        openWeChatOrder(
          controlConfig.weChatInstallPath,
          detail.projectLocalPath,
        );
        return 'success';
      } else {
        throw '需要配置微信开发者工具bin安装路径';
      }
    }
    throw '未查询到对应项目';
  }
  throw '项目id未传入';
}
