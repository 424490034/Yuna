import { NodeIPCServerUrl } from '../../consts/router';
import {
  applyEdgeNetworkPolicyFromStore,
  querySearchSuggest,
  querySettings,
  resetSettings,
  updateSettings,
} from '../../server/edge/settings';

export default {
  [NodeIPCServerUrl.EdgeElectronSettingsQuery]: querySettings,
  [NodeIPCServerUrl.EdgeElectronSettingsUpdate]: updateSettings,
  [NodeIPCServerUrl.EdgeElectronSettingsReset]: resetSettings,
  [NodeIPCServerUrl.EdgeSearchSuggest]: querySearchSuggest,
};

// info 路由注册即启动加载持久化网络策略到 edgePlaywright wire（失败时保持默认放行，后续查询会重试）
void applyEdgeNetworkPolicyFromStore();
