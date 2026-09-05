/**
 * feishuRpc — IDE 飞书 bot 用户授权 RPC（/ide/feishu/rpc）
 *
 * 承载 feishu:getCallbackUrls / runOauth / cancelOauth / disconnect 四通道：
 * - getCallbackUrls：返回本地回调地址（用户抄到飞书开放平台后台的重定向 URL）
 * - runOauth：读 integration 的 appId/appSecret → 授权码流程 → 凭证写回 settings store
 * - cancelOauth：终止进行中的授权（关回调 server + AbortFlag）
 * - disconnect：清空 integration 的 user token 字段
 */
import { shell } from 'electron';
import type { LogicFuncProps } from '../../router';
import { StoreStorageKey } from '../../../../consts';
import { settingsStore } from './settingsRpc';
import {
  FEISHU_OAUTH_PATH,
  buildFeishuAuthorizeUrl,
  createFeishuState,
  exchangeFeishuCode,
  fetchFeishuUserInfo,
  startFeishuLocalServer,
  type FeishuLocalServer,
} from './feishuOauthCore';

/** 渲染层 feishu bot 配置宽松形状 */
interface FeishuBotConfigLike {
  appId?: unknown;
  appSecret?: unknown;
  userAccessToken?: unknown;
  userRefreshToken?: unknown;
  userAccessTokenExpiresAt?: unknown;
  userAuthorizedOpenId?: unknown;
  userAuthorizedName?: unknown;
}

/** integration 宽松形状 */
interface BotIntegrationLike {
  id?: unknown;
  platform?: unknown;
  feishu?: FeishuBotConfigLike;
}

export type IdeFeishuRpcReq = {
  action?: string;
  integrationId?: string;
};

export type IdeFeishuRpcResp = {
  ok: boolean;
  error?: string;
  message?: string;
  [key: string]: unknown;
};

type Props = LogicFuncProps<IdeFeishuRpcReq, IdeFeishuRpcResp>;

/** 进行中的授权会话（同一时刻仅一个） */
interface ActiveOAuthSession {
  state: string;
  server: FeishuLocalServer | null;
  cancelled: boolean;
}

/** 当前进行中的授权（单例） */
let activeSession: ActiveOAuthSession | null = null;

/** 读取设置快照（settings store 单点） */
function readSettings(): Record<string, unknown> {
  return (settingsStore.get(StoreStorageKey.IdeAsyncSettingsStore) as Record<string, unknown> | undefined) ?? {};
}

/** 从设置快照中读 integrations 数组 */
function readIntegrations(settings: Record<string, unknown>): BotIntegrationLike[] {
  const bots = (settings.bots ?? {}) as Record<string, unknown>;
  return Array.isArray(bots.integrations) ? (bots.integrations as BotIntegrationLike[]) : [];
}

/** read-modify-write：按 integrationId 更新 feishu 字段（原子性由同步执行保证） */
function updateFeishuFields(
  integrationId: string,
  updater: (feishu: Record<string, unknown>) => Record<string, unknown>,
): boolean {
  const settings = readSettings();
  const bots = (settings.bots ?? {}) as Record<string, unknown>;
  const integrations = readIntegrations(settings);
  const idx = integrations.findIndex((i) => i.id === integrationId);
  if (idx < 0) {
    return false;
  }
  const current = (integrations[idx].feishu ?? {}) as Record<string, unknown>;
  integrations[idx] = { ...integrations[idx], feishu: updater({ ...current }) };
  settingsStore.set(StoreStorageKey.IdeAsyncSettingsStore, {
    ...settings,
    bots: { ...bots, integrations },
  });
  return true;
}

/** 终止当前授权会话（若有） */
function abortActiveSession(): void {
  if (!activeSession) {
    return;
  }
  activeSession.cancelled = true;
  activeSession.server?.close();
  activeSession = null;
}

/** /ide/feishu/rpc 入口 */
export default async function (props: Props): Promise<IdeFeishuRpcResp> {
  const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
  const action = typeof body.action === 'string' ? body.action : '';
  const integrationId = typeof body.integrationId === 'string' ? body.integrationId : '';

  switch (action) {
    // info 本地回调地址展示（用户配置到飞书开放平台「重定向 URL」）
    case 'feishu:getCallbackUrls': {
      return { ok: true, urls: [`http://localhost:${1456}${FEISHU_OAUTH_PATH}`] };
    }

    // info 发起用户授权：读 appId/appSecret → 打授权页 → 本地收码 → 换 token → 写 store
    case 'feishu:runOauth': {
      if (!integrationId) {
        return { ok: false, error: 'missing-integration-id' };
      }
      const integration = readIntegrations(readSettings()).find((i) => i.id === integrationId);
      if (!integration || integration.platform !== 'feishu') {
        return { ok: false, error: 'integration-not-found' };
      }
      const feishu = integration.feishu ?? {};
      const appId = String(feishu.appId ?? '').trim();
      const appSecret = String(feishu.appSecret ?? '').trim();
      if (!appId || !appSecret) {
        return { ok: false, error: 'missing-app-credentials' };
      }

      // info 单例会话：已有进行中授权则拒绝并发
      abortActiveSession();
      const state = createFeishuState();
      const server = await startFeishuLocalServer(state);
      const session: ActiveOAuthSession = { state, server, cancelled: false };
      activeSession = session;

      try {
        const redirectUri = `http://localhost:${1456}${FEISHU_OAUTH_PATH}`;
        await shell.openExternal(buildFeishuAuthorizeUrl({ appId, appSecret, redirectUri, state }));

        const code = server ? (await server.waitForCode(300_000))?.code : undefined;
        if (session.cancelled) {
          return { ok: false, error: 'cancelled' };
        }
        if (!code) {
          return { ok: false, error: 'callback-timeout', message: '授权超时（5 分钟）未收到回调' };
        }

        const token = await exchangeFeishuCode({ appId, appSecret, code, redirectUri });
        const userInfo = await fetchFeishuUserInfo(token.userAccessToken);

        const updated = updateFeishuFields(integrationId, (feishu) => ({
          ...feishu,
          userAccessToken: token.userAccessToken,
          userRefreshToken: token.userRefreshToken,
          userAccessTokenExpiresAt: token.expiresAtMs,
          userAuthorizedOpenId: userInfo.openId ?? '',
          userAuthorizedName: userInfo.name ?? '',
        }));
        if (!updated) {
          return { ok: false, error: 'integration-not-found' };
        }
        return {
          ok: true,
          expiresAtMs: token.expiresAtMs,
          openId: userInfo.openId ?? '',
          name: userInfo.name ?? '',
        };
      } catch (err) {
        return {
          ok: false,
          error: 'oauth-failed',
          message: err instanceof Error ? err.message : String(err),
        };
      } finally {
        server?.close();
        if (activeSession === session) {
          activeSession = null;
        }
        session.cancelled = true;
      }
    }

    // info 取消进行中的授权
    case 'feishu:cancelOauth': {
      abortActiveSession();
      return { ok: true };
    }

    // info 断开授权：清空 integration 的用户 token 字段
    case 'feishu:disconnect': {
      if (!integrationId) {
        return { ok: false, error: 'missing-integration-id' };
      }
      const updated = updateFeishuFields(integrationId, (feishu) => ({
        ...feishu,
        userAccessToken: '',
        userRefreshToken: '',
        userAccessTokenExpiresAt: 0,
        userAuthorizedOpenId: '',
        userAuthorizedName: '',
      }));
      return updated ? { ok: true } : { ok: false, error: 'integration-not-found' };
    }

    default:
      return { ok: false, error: 'invalid-action' };
  }
}
