import { NodeIPCServerUrl } from '../../consts/router';
import {
  clearHistory,
  deleteHistory,
  queryHistory,
  recordHistory,
} from '../../server/edge/history';

export default {
  [NodeIPCServerUrl.EdgeHistoryQuery]: queryHistory,
  [NodeIPCServerUrl.EdgeHistoryRecord]: recordHistory,
  [NodeIPCServerUrl.EdgeHistoryDelete]: deleteHistory,
  [NodeIPCServerUrl.EdgeHistoryClear]: clearHistory,
};
