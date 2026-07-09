import { NodeIPCServerUrl } from '../../consts/router';
import {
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
