import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';
import { OpenClawControl } from '../../types/ai/openclawControlType';
import {
  getSetting,
  setSetting,
  getAllSettings,
} from '../../../openclaw/utils/store';

class OpenClawControlModelClass extends ListModel {
  modelKey = StoreStorageKey.OpenClawControlStore;

  constructor() {
    super();
    this.init();
  }

  // info 初始化OpenClaw全局配置
  public async init() {
    const config = await this.getOpenClawControl();

    // info 不存在默认数据 默认生成
    if (!config) {
      const initData: OpenClawControl = {
        theme: 'system',
        gatewayAutoStart: false,
        gatewayPort: 18789,
        gatewayToken: '',
        proxyEnabled: false,
        proxyServer: '',
        proxyHttpServer: '',
        proxyHttpsServer: '',
        proxyAllServer: '',
        proxyBypassRules: '<local>;localhost;127.0.0.1;::1',
        sidebarCollapsed: false,
        devModeUnlocked: false,
        setupComplete: false,
      };

      await this.updateOpenClawControlStore(initData);
    } else {
      // info 检查对应参数是否存在
      const defaults: OpenClawControl = {
        theme: 'system',
        gatewayAutoStart: false,
        gatewayPort: 18789,
        gatewayToken: '',
        proxyEnabled: false,
        proxyServer: '',
        proxyHttpServer: '',
        proxyHttpsServer: '',
        proxyAllServer: '',
        proxyBypassRules: '<local>;localhost;127.0.0.1;::1',
        sidebarCollapsed: false,
        devModeUnlocked: false,
        setupComplete: false,
      };

      let needsUpdate = false;
      const newConfig = { ...config };

      const keys = Object.keys(defaults) as Array<keyof OpenClawControl>;
      for (const key of keys) {
        if (newConfig[key] === undefined) {
          (newConfig as Record<string, unknown>)[key] = defaults[key];
          needsUpdate = true;
        }
      }

      if (needsUpdate) {
        await this.updateOpenClawControlStore(newConfig);
      }
    }

    return;
  }

  // info 查询OpenClaw全局相关配置
  public async query(): Promise<OpenClawControl> {
    return (await this.getOpenClawControl()) as OpenClawControl;
  }

  // info 修改OpenClaw全局相关配置
  public async update(data: Partial<OpenClawControl>) {
    const config = await this.getOpenClawControl();

    const newConfig = {
      ...config,
      ...data,
    } as OpenClawControl;

    await this.updateOpenClawControlStore(newConfig);
  }

  // info 获取单个配置值
  public async getSetting<K extends keyof OpenClawControl>(
    key: K,
  ): Promise<OpenClawControl[K]> {
    return getSetting(key as keyof import('../../../openclaw/utils/store').AppSettings) as Promise<OpenClawControl[K]>;
  }

  //info 全量更新OpenClaw配置
  private async updateOpenClawControlStore(openClawDatas: OpenClawControl) {
    const keys: Array<keyof OpenClawControl> = [
      'theme',
      'gatewayAutoStart',
      'gatewayPort',
      'gatewayToken',
      'proxyEnabled',
      'proxyServer',
      'proxyHttpServer',
      'proxyHttpsServer',
      'proxyAllServer',
      'proxyBypassRules',
      'sidebarCollapsed',
      'devModeUnlocked',
      'setupComplete',
    ];

    for (const key of keys) {
      await setSetting(
        key as keyof import('../../../openclaw/utils/store').AppSettings,
        openClawDatas[key] as never,
      );
    }
  }

  // info 获取所有OpenClaw配置
  private async getOpenClawControl(): Promise<OpenClawControl> {
    const allSettings = await getAllSettings();

    return {
      theme: allSettings.theme,
      gatewayAutoStart: allSettings.gatewayAutoStart,
      gatewayPort: allSettings.gatewayPort,
      gatewayToken: allSettings.gatewayToken,
      proxyEnabled: allSettings.proxyEnabled,
      proxyServer: allSettings.proxyServer,
      proxyHttpServer: allSettings.proxyHttpServer,
      proxyHttpsServer: allSettings.proxyHttpsServer,
      proxyAllServer: allSettings.proxyAllServer,
      proxyBypassRules: allSettings.proxyBypassRules,
      sidebarCollapsed: allSettings.sidebarCollapsed,
      devModeUnlocked: allSettings.devModeUnlocked,
      setupComplete: allSettings.setupComplete,
    };
  }
}

// info 默认导出单例模式
export const OpenClawControlModel = new OpenClawControlModelClass();
