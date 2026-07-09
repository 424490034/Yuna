import { LogicFuncProps } from '../../../router';
import { ProjectEventTrack } from '../../../store/eventTrack/project';
import { BasicsProject } from '../../../store/project/basicsProject';
import { EventTrackActionTypes } from '../../../types/eventTrack/projectEventTrack';
import { openPowerShellOrder } from '../../../utils/project/basicsOpenOrders/powerShell';
import { ContextMenuOpenBasicsOrderRequest } from './openWeChats';

type OpenPowerShellProps = LogicFuncProps<
  void,
  ContextMenuOpenBasicsOrderRequest
>;

export default async function (requestData: OpenPowerShellProps) {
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
        actionType: EventTrackActionTypes.PowerShell,
      });
      openPowerShellOrder(detail.projectLocalPath);
      return 'success';
    }
    throw '未查询到对应项目';
  }
  openPowerShellOrder();
  return 'success';
}
