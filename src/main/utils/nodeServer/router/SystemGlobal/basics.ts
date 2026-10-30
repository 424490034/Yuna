import { NodeIPCServerUrl } from '../../consts/router';
import QueryControlFunc from '../../server/systemGlobalControl/queryControl';
import UpdateAppShortcutFunc from '../../server/systemGlobalControl/appShortcut/update';
import GetActivityTailFunc from '../../server/systemGlobalControl/activity/getTail';

export default {
  [NodeIPCServerUrl.SystemGlobalQuery]: QueryControlFunc,
  [NodeIPCServerUrl.SystemGlobalUpdateAppShortcut]: UpdateAppShortcutFunc,
  [NodeIPCServerUrl.SystemGlobalGetActivityTail]: GetActivityTailFunc,
};
