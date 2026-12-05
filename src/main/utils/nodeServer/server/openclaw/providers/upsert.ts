import { getProviderService } from '../../../../openclaw/services/providers/provider-service';
import { syncSavedProviderToRuntime, syncUpdatedProviderToRuntime } from '../../../../openclaw/services/providers/provider-runtime-sync';
import { providerAccountToConfig } from '../../../../openclaw/services/providers/provider-store';
import { getGatewayManager } from '../instance';
import { refreshOpenClawAccountCache } from '../../../../aiRuntime/ide/chat/openclawAccountCache';
import { triggerIdeProviderProjectionRefresh } from '../../../../aiRuntime/ide/plugins/cordis/cordisProjectionTrigger';
import { broadcastYunaSettingsChanged } from '../../../../routerWin/ide/yunaAppWindow';
import type { LogicFuncProps } from '../../../router';
import type { ProviderAccount } from '../../../../openclaw/shared/providers/types';
import type { ProviderConfig } from '../../../../openclaw/utils/secure-storage';

/** 创建或更新 Provider（本地 providerService 写入 + 同步运行时，与 YuanX 一致） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  try {
    const body = (requestBody.body || {}) as {
      providerId?: string;
      account?: ProviderAccount;
      apiKey?: string;
      updates?: Partial<ProviderAccount>;
      config?: ProviderConfig;
    };
    const providerService = getProviderService();
    const manager = getGatewayManager();
    if (body.account) {
      const account = await providerService.createAccount(body.account, body.apiKey);
      await syncSavedProviderToRuntime(providerAccountToConfig(account), body.apiKey, manager);
      // info 平台账户变更后刷新 IDE 侧账户缓存（同步解析路径依赖）
      void refreshOpenClawAccountCache();
      // info 广播 models 域变更：IDE 各窗口重取设置，平台提供商/模型选择器即时跟随
      broadcastYunaSettingsChanged('models');
      // info 平台账户变更后重投影 cordis provider（外部插件专用模型跟随账号变化）
      triggerIdeProviderProjectionRefresh();
      return { success: true, account };
    }
    if (body.providerId && body.updates) {
      const nextAccount = await providerService.updateAccount(body.providerId, body.updates, body.apiKey);
      await syncUpdatedProviderToRuntime(providerAccountToConfig(nextAccount), body.apiKey, manager);
      // info 平台账户变更后刷新 IDE 侧账户缓存（同步解析路径依赖）
      void refreshOpenClawAccountCache();
      // info 广播 models 域变更：IDE 各窗口重取设置，平台提供商/模型选择器即时跟随
      broadcastYunaSettingsChanged('models');
      // info 平台账户变更后重投影 cordis provider（外部插件专用模型跟随账号变化）
      triggerIdeProviderProjectionRefresh();
      return { success: true, account: nextAccount };
    }
    if (body.config) {
      await providerService.saveLegacyProvider(body.config);
      return { success: true };
    }
    return { success: false, error: '缺少必要参数' };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
