import { NodeIPCServerUrl } from '../../consts/router';
import ComposeConfigQueryFunc from '../../server/video/compose/config/query';
import ComposeConfigEditFunc from '../../server/video/compose/config/edit';
import ComposeTaskAddFunc from '../../server/video/compose/task/add';
import ComposeTaskEditFunc from '../../server/video/compose/task/edit';
import ComposeTaskDelFunc from '../../server/video/compose/task/del';
import ComposeTaskQueryFunc from '../../server/video/compose/task/query';
import ComposeStartFunc from '../../server/video/compose/start';
import ComposeProgressQueryFunc, { composeProgressSocket as ComposeProgressSocketFunc } from '../../server/video/compose/progress';

export default {
  [NodeIPCServerUrl.VideoComposeConfigQuery]: ComposeConfigQueryFunc,
  [NodeIPCServerUrl.VideoComposeConfigEdit]: ComposeConfigEditFunc,
  [NodeIPCServerUrl.VideoComposeTaskAdd]: ComposeTaskAddFunc,
  [NodeIPCServerUrl.VideoComposeTaskEdit]: ComposeTaskEditFunc,
  [NodeIPCServerUrl.VideoComposeTaskDel]: ComposeTaskDelFunc,
  [NodeIPCServerUrl.VideoComposeTaskQuery]: ComposeTaskQueryFunc,
  [NodeIPCServerUrl.VideoComposeStart]: ComposeStartFunc,
  [NodeIPCServerUrl.VideoComposeProgressQuery]: ComposeProgressQueryFunc,
  [NodeIPCServerUrl.VideoComposeProgress]: ComposeProgressSocketFunc,
};
