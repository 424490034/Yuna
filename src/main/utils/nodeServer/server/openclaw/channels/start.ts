import {
  startWeChatLoginSession,
  waitForWeChatLoginSession,
  cancelWeChatLoginSession,
  saveWeChatAccountState,
} from '../../../../openclaw/utils/wechat-login';
import { whatsAppLoginManager } from '../../../../openclaw/utils/whatsapp-login';
import {
  saveChannelConfig,
  cleanupDanglingWeChatPluginState,
} from '../../../../openclaw/utils/channel-config';
import { ensureWeChatPluginInstalled } from '../../../../openclaw/utils/plugin-install';
import {
  buildQrChannelEventName,
  toUiChannelType,
  UI_WECHAT_CHANNEL_TYPE,
} from '../../../../openclaw/utils/channel-alias';
import { getGatewayManager } from '../instance';
import mainWindowHolder from '../../../mainWindow';
import type { LogicFuncProps } from '../../../router';

/** 微信二维码超时时间（毫秒） */
const WECHAT_QR_TIMEOUT_MS = 480_000;

/** 活跃的二维码登录会话（loginKey → sessionKey） */
const activeQrLogins = new Map<string, string>();

/** 构建登录会话的唯一标识 */
function buildQrLoginKey(channelType: string, accountId?: string): string {
  return `${toUiChannelType(channelType)}:${accountId?.trim() || '__new__'}`;
}

/** 注册活跃的二维码登录会话 */
function setActiveQrLogin(
  channelType: string,
  sessionKey: string,
  accountId?: string,
): string {
  const loginKey = buildQrLoginKey(channelType, accountId);
  activeQrLogins.set(loginKey, sessionKey);
  return loginKey;
}

/** 检查登录会话是否仍然活跃 */
function isActiveQrLogin(loginKey: string, sessionKey: string): boolean {
  return activeQrLogins.get(loginKey) === sessionKey;
}

/** 清除活跃的二维码登录会话 */
function clearActiveQrLogin(channelType: string, accountId?: string): void {
  activeQrLogins.delete(buildQrLoginKey(channelType, accountId));
}

/** 向渲染进程推送渠道事件（与 YuanX emitChannelEvent 一致） */
function emitChannelEvent(
  channelType: string,
  event: 'qr' | 'success' | 'error',
  payload: unknown,
): void {
  const eventName = buildQrChannelEventName(channelType, event);
  const win = mainWindowHolder.getMainWindow();
  if (win && !win.isDestroyed()) {
    win.webContents.send(eventName, payload);
  }
}

/** 异步等待微信扫码登录完成（后台执行，不阻塞请求返回） */
async function awaitWeChatQrLogin(
  sessionKey: string,
  loginKey: string,
  requestedAccountId?: string,
): Promise<void> {
  try {
    const result = await waitForWeChatLoginSession({
      sessionKey,
      timeoutMs: WECHAT_QR_TIMEOUT_MS,
      accountId: requestedAccountId,
      onQrRefresh: async ({ qrcodeUrl }) => {
        if (!isActiveQrLogin(loginKey, sessionKey)) {
          return;
        }
        emitChannelEvent(UI_WECHAT_CHANNEL_TYPE, 'qr', {
          qr: qrcodeUrl,
          raw: qrcodeUrl,
          sessionKey,
        });
      },
    });

    if (!isActiveQrLogin(loginKey, sessionKey)) {
      return;
    }

    if (!result.connected || !result.accountId || !result.botToken) {
      emitChannelEvent(
        UI_WECHAT_CHANNEL_TYPE,
        'error',
        result.message || '微信登录未完成',
      );
      return;
    }

    /* 保存微信账号状态到本地 */
    const normalizedAccountId = await saveWeChatAccountState(result.accountId, {
      token: result.botToken,
      baseUrl: result.baseUrl,
      userId: result.userId,
    });

    /* 保存渠道配置 */
    await saveChannelConfig(
      UI_WECHAT_CHANNEL_TYPE,
      { enabled: true },
      normalizedAccountId,
    );

    /* 触发 Gateway 重启使配置生效 */
    const manager = getGatewayManager();
    if (manager.isConnected()) {
      manager.debouncedRestart();
    }

    if (!isActiveQrLogin(loginKey, sessionKey)) {
      return;
    }

    emitChannelEvent(UI_WECHAT_CHANNEL_TYPE, 'success', {
      accountId: normalizedAccountId,
      rawAccountId: result.accountId,
      message: result.message,
    });
  } catch (error) {
    if (!isActiveQrLogin(loginKey, sessionKey)) {
      return;
    }
    emitChannelEvent(UI_WECHAT_CHANNEL_TYPE, 'error', String(error));
  } finally {
    if (isActiveQrLogin(loginKey, sessionKey)) {
      activeQrLogins.delete(loginKey);
    }
    await cancelWeChatLoginSession(sessionKey);
  }
}

/** 启动渠道连接（根据渠道类型分发到微信/WhatsApp 二维码登录流程） */
export default async function ({
  requestBody,
}: LogicFuncProps<Record<string, unknown>, unknown>) {
  const body = (requestBody.body || {}) as Record<string, unknown>;
  const channelType = String(body.channelType || '').trim();
  const accountId =
    typeof body.accountId === 'string' ? body.accountId.trim() : undefined;

  if (!channelType) {
    return { success: false, error: '缺少 channelType 参数' };
  }

  const uiType = toUiChannelType(channelType);

  try {
    /* 微信：安装插件 → 清理残留状态 → 启动登录会话 → 后台等待扫码 */
    if (uiType === UI_WECHAT_CHANNEL_TYPE) {
      const installResult = await ensureWeChatPluginInstalled();
      if (!installResult.installed) {
        return {
          success: false,
          error: installResult.warning || '微信插件安装失败',
        };
      }

      await cleanupDanglingWeChatPluginState();

      const startResult = await startWeChatLoginSession({
        accountId,
        force: true,
      });

      if (!startResult.qrcodeUrl || !startResult.sessionKey) {
        throw new Error(startResult.message || '获取微信二维码失败');
      }

      /* 推送二维码到渲染进程 */
      const loginKey = setActiveQrLogin(
        UI_WECHAT_CHANNEL_TYPE,
        startResult.sessionKey,
        accountId,
      );
      emitChannelEvent(UI_WECHAT_CHANNEL_TYPE, 'qr', {
        qr: startResult.qrcodeUrl,
        raw: startResult.qrcodeUrl,
        sessionKey: startResult.sessionKey,
      });

      /* 后台等待扫码结果 */
      void awaitWeChatQrLogin(startResult.sessionKey, loginKey, accountId);

      return { success: true };
    }

    /* WhatsApp：启动登录管理器（事件通过 whatsAppLoginManager 全局监听转发） */
    if (uiType === 'whatsapp') {
      await whatsAppLoginManager.start(accountId);
      return { success: true };
    }

    /* 其他渠道类型暂不支持通过此接口启动 */
    return { success: false, error: `不支持的渠道类型: ${channelType}` };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}

/** 导出清理函数供 cancel.ts 使用 */
export { clearActiveQrLogin, activeQrLogins };
