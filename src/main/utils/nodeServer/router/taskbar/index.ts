import { NodeIPCServerUrl } from '../../consts/router'
import taskbarInfo from '../../server/taskbar/info'
import taskbarSetAutoHide from '../../server/taskbar/setAutoHide'

export const taskbarRouter = {
  [NodeIPCServerUrl.TaskbarInfo]: taskbarInfo,
  [NodeIPCServerUrl.TaskbarSetAutoHide]: taskbarSetAutoHide,
}