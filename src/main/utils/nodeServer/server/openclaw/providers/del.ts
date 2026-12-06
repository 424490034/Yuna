import { getProviderService } from '../../../../openclaw/services/providers/provider-service';
import {
  syncDeletedProviderToRuntime,
  syncDeletedProviderApiKeyToRuntime,
  syncDefaultProviderToRuntime,
} from '../../../../openclaw/services/providers/provider-runtime-sync';
import { providerAccountToConfig } from '../../../../openclaw/services/providers/provider-store';
import { getGatewayManager } from '../instance';
import { refreshOpenClawAccountCache } from '../../../../aiRuntime/ide/chat/openclawAccountCache';
import { triggerIdeProviderProjectionRefresh } from '../../../../aiRuntime/ide/plugins/cordis/cordisProjectionTrigger';
import { broadcastYunaSettingsChanged } from '../../../../routerWin/ide/yunaAppWindow';
import type { LogicFuncProps } from '../../../router';
import type { ProviderAccount } from '../../../../openclaw/shared/providers/types';

/**
 * 选择删除默认账号后的替代默认账号
 * 排序规则：enabled 优先 → updatedAt 倒序 → id 字典序
 * @param accounts - 全部 Provider 账户列表
 * @param deletedAccountId - 已删除的账户 ID
 * @returns 替代账户，无可用候选时返回 undefined
 */
function selectReplacementDefaultAccount(
  accounts: ProviderAccount[],
  deletedAccountId: string,
): ProviderAccount | undefined {
  return accounts
    .filter((account) => account.id !== deletedAccountId)
    .sort((left, right) => {
      if (left.enabled !== right.enabled) {
        return left.enabled ? -1 : 1;
      }
      const updatedAtOrder = right.updatedAt.localeCompare(left.updatedAt);
      return updatedAtOrder !== 0 ? updatedAtOrder : left.id.localeCompare(right.id);
    })[0];
}

/**
 * 删除 Provider（本地 providerService 删除 + 同步运行时）
 * 删除当前默认账号时自动选定替代默认，避免删除后无默认 Provider
 */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  try {
    const { providerId, accountId, apiKeyOnly } = (requestBody.body || {}) as {
      providerId?: string;
      accountId?: string;
      apiKeyOnly?: boolean;
    };
    if (!providerId && !accountId) {
      return { success: false, error: '缺少 providerId 或 accountId 参数' };
    }
    const providerService = getProviderService();
    const manager = getGatewayManager();
    const targetId = accountId || providerId || '';
    const existing = await providerService.getAccount(targetId);

    // 仅删除密钥（apiKeyOnly）不触发默认重分配，只清理 legacy api key
    if (apiKeyOnly) {
      await providerService.deleteLegacyProviderApiKey(targetId);
      await syncDeletedProviderApiKeyToRuntime(
        existing ? providerAccountToConfig(existing) : null,
        targetId,
        undefined,
      );
      // info 平台账户变更后刷新 IDE 侧账户缓存（同步解析路径依赖）
      void refreshOpenClawAccountCache();
      // info 广播 models 域变更：IDE 各窗口重取设置，平台提供商/模型选择器即时跟随
      broadcastYunaSettingsChanged('models');
      // info 平台账户变更后重投影 cordis provider（外部插件专用模型跟随账号变化）
      triggerIdeProviderProjectionRefresh();
      return { success: true };
    }

    // 删除前判断是否删除的是当前默认，若是则提前选定替代默认
    const currentDefaultAccountId = await providerService.getDefaultAccountId();
    const replacementDefault = currentDefaultAccountId === targetId
      ? selectReplacementDefaultAccount(await providerService.listAccounts(), targetId)
      : undefined;

    await providerService.deleteAccount(targetId);

    // 存在替代默认时，设置为新的默认并同步到运行时
    if (replacementDefault) {
      await providerService.setDefaultAccount(replacementDefault.id);
      await syncDefaultProviderToRuntime(replacementDefault.id);
    }

    await syncDeletedProviderToRuntime(
      existing ? providerAccountToConfig(existing) : null,
      targetId,
      manager,
      undefined,
    );
    // info 平台账户变更后刷新 IDE 侧账户缓存（同步解析路径依赖）
    void refreshOpenClawAccountCache();
    // info 广播 models 域变更：IDE 各窗口重取设置，平台提供商/模型选择器即时跟随
    broadcastYunaSettingsChanged('models');
    // info 平台账户变更后重投影 cordis provider（外部插件专用模型跟随账号变化）
    triggerIdeProviderProjectionRefresh();
    return {
      success: true,
      replacementDefaultAccountId: replacementDefault?.id ?? null,
    };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
