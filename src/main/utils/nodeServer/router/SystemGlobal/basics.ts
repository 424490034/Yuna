import { NodeIPCServerUrl } from '../../consts/router';
import QueryControlFunc from '../../server/systemGlobalControl/queryControl';
import UpdateAppShortcutFunc from '../../server/systemGlobalControl/appShortcut/update';
import UpdateTraceFunc from '../../server/systemGlobalControl/trace/update';
import GetTraceDataFunc from '../../server/systemGlobalControl/trace/getData';
import CleanTraceDataFunc from '../../server/systemGlobalControl/trace/cleanLocalData';
import GetActivityTailFunc from '../../server/systemGlobalControl/activity/getTail';

export default {
  [NodeIPCServerUrl.SystemGlobalQuery]: QueryControlFunc,
  [NodeIPCServerUrl.SystemGlobalUpdateAppShortcut]: UpdateAppShortcutFunc,
  [NodeIPCServerUrl.SystemGlobalUpdateTrace]: UpdateTraceFunc,
  [NodeIPCServerUrl.SystemGlobalGetTraceData]: GetTraceDataFunc,
  [NodeIPCServerUrl.SystemGlobalCleanTraceData]: CleanTraceDataFunc,
  [NodeIPCServerUrl.SystemGlobalGetActivityTail]: GetActivityTailFunc,
};
