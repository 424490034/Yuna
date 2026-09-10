import { deviceOAuthManager } from '../../../../openclaw/utils/device-oauth';
import { browserOAuthManager } from '../../../../openclaw/utils/browser-oauth';
import type { BrowserOAuthProviderType } from '../../../../openclaw/utils/browser-oauth';
import { refreshOpenClawAccountCache } from '../../../../aiRuntime/ide/chat/openclawAccountCache';
import type { LogicFuncProps } from '../../../router';

/** Device OAuth 支持的 Provider 类型 */
const DEVICE_OAUTH_PROVIDERS = new Set(['minimax-portal', 'minimax-portal-cn', 'qwen-portal']);

/** 处理 OAuth 流程（支持 Device OAuth 和 Browser OAuth 两种模式） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const body = requestBody.body as Record<string, unknown>;
  const action = body.action as string;
  const provider = String(body.provider || '');
  const region = body.region as string | undefined;
  const code = body.code as string | undefined;
  const accountId = body.accountId as string | undefined;
  const label = body.label as string | undefined;

  if (typeof action !== 'string' || !['start', 'cancel', 'submit'].includes(action)) {
    return { success: false, error: '缺少 action 参数 (start/cancel/submit)' };
  }

  try {
    if (action === 'start') {
      if (!provider) {
        return { success: false, error: '缺少 provider 参数' };
      }
      if (DEVICE_OAUTH_PROVIDERS.has(provider)) {
        const result = await deviceOAuthManager.startFlow(
          provider as 'minimax-portal' | 'minimax-portal-cn' | 'qwen-portal',
          (region as 'global' | 'cn') || 'global',
          { accountId, label },
        );
        return { success: true, result };
      }
      const result = await browserOAuthManager.startFlow(
        provider as BrowserOAuthProviderType,
        { accountId, label },
      );
      return { success: true, result };
    }

    if (action === 'cancel') {
      if (DEVICE_OAUTH_PROVIDERS.has(provider)) {
        await deviceOAuthManager.stopFlow();
      } else {
        await browserOAuthManager.stopFlow();
      }
      return { success: true };
    }

    if (action === 'submit') {
      if (typeof code !== 'string' || !code.trim()) {
        return { success: false, error: '缺少 code 参数' };
      }
      const result = browserOAuthManager.submitManualCode(code);
      // info OAuth 凭证变更后刷新 IDE 侧账户缓存（同步解析路径依赖）
      void refreshOpenClawAccountCache();
      return { success: true, result };
    }

    return { success: false, error: `不支持的操作: ${action}` };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
