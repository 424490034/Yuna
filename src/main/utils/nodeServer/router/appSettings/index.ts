import { NodeIPCServerUrl } from '../../consts/router';
import loadAppSettings from '../../server/appSettings/load';
import saveAppSettings from '../../server/appSettings/save';
import restartApp from '../../server/appSettings/restart';

/** 宿主应用级设置路由 */
export const appSettingsRouter = {
  /** 读取应用设置 */
  [NodeIPCServerUrl.AppSettingsLoad]: loadAppSettings,
  /** 保存应用设置 */
  [NodeIPCServerUrl.AppSettingsSave]: saveAppSettings,
  /** 重启应用 */
  [NodeIPCServerUrl.AppRestart]: restartApp,
};
