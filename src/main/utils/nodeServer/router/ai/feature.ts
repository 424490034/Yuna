// info Feature 设置路由映射
import { NodeIPCServerUrl } from '../../consts/router';
import {
  listSettingsHandler,
  updateSettingHandler,
  setDisableAllHandler,
  resetSettingsHandler,
} from '../../server/ai/feature/router';

export default {
  [NodeIPCServerUrl.FeatureListSettings]: listSettingsHandler,
  [NodeIPCServerUrl.FeatureUpdateSetting]: updateSettingHandler,
  [NodeIPCServerUrl.FeatureSetDisableAll]: setDisableAllHandler,
  [NodeIPCServerUrl.FeatureResetSettings]: resetSettingsHandler,
};
