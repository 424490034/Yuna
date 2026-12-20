import { deadline } from '@deepseek-ai/dsh-timeout';

/**
 * botConnectivityCore — Bot 渠道连通性测试纯核心（洋葱圈 Core 层）
 * 参考 Yuna botConnectivity 的验证语义：飞书 app_access_token 内部端点换 token，
 * 成功即证明 appId/appSecret 凭据真实有效（非仅配置完整性校验）。
 * IO（HTTP 请求）用注入的 fetch 执行，保持 Core 无直接网络依赖、可单测。
 */

/** 连通性测试统一结果 */
export type BotConnectivityResult = {
  /** 是否连通（凭据有效） */
  ok: boolean;
  /** 用户可读结果消息 */
  message: string;
};

/** 飞书凭据载荷（渲染层 BotIntegrationConfig.feishu 切片） */
export type FeishuCredentialPayload = {
  appId?: unknown;
  appSecret?: unknown;
};

/** Bot 集成宽松载荷（渲染层整个 BotIntegrationConfig） */
export type BotIntegrationPayload = {
  name?: unknown;
  platform?: unknown;
  feishu?: FeishuCredentialPayload;
};

/** 飞书 app_access_token 响应最小形状 */
export type FeishuTokenResponse = {
  code?: unknown;
  msg?: unknown;
};

/** 配置完整性预检（名称非空 + 平台凭据齐全；不通过直接短路返回） */
export function validateBotIntegrationConfig(
  integration: BotIntegrationPayload,
): BotConnectivityResult | null {
  const name = String(integration.name ?? '').trim();
  if (!name) {
    return { ok: false, message: 'bot 名称不能为空' };
  }
  if (String(integration.platform ?? '') === 'feishu') {
    const appId = String(integration.feishu?.appId ?? '').trim();
    const appSecret = String(integration.feishu?.appSecret ?? '').trim();
    if (!appId || !appSecret) {
      return { ok: false, message: '飞书 appId/appSecret 未配置' };
    }
  }
  return null;
}

/**
 * 飞书凭据真实连通验证（POST internal/app_access_token 换 token）
 * @param fetchImpl HTTP 执行器（生产传全局 fetch，测试注入 stub）
 * @param baseUrl 飞书开放平台端点（默认 https://open.feishu.cn）
 */
export async function testFeishuCredential(
  appId: string,
  appSecret: string,
  fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis),
  baseUrl = 'https://open.feishu.cn',
): Promise<BotConnectivityResult> {
  // info 10s 超时复用官方 deadline
  const requestDeadline = deadline(undefined, 10_000, 'BOT_CONNECTIVITY_TIMEOUT');
  try {
    const resp = await fetchImpl(`${baseUrl}/open-apis/auth/v3/app_access_token/internal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ app_id: appId, app_secret: appSecret }),
      signal: requestDeadline.signal,
    });
    if (!resp.ok) {
      return { ok: false, message: `飞书服务响应异常（HTTP ${resp.status}）` };
    }
    const data = (await resp.json()) as FeishuTokenResponse;
    // info 飞书侧 code=0 表示凭据有效换到 token；非 0 的 msg 为官方错误描述
    if (Number(data.code ?? -1) !== 0) {
      return { ok: false, message: `飞书凭据无效: ${String(data.msg ?? '未知错误')}` };
    }
    return { ok: true, message: '飞书已连接，应用凭据有效。' };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? `连接飞书失败: ${err.message}` : '连接飞书失败',
    };
  } finally {
    requestDeadline[Symbol.dispose]();
  }
}

/** Bot 集成连通性测试入口（按 platform 分派；未支持平台诚实告知） */
export async function testBotIntegrationConnection(
  integration: BotIntegrationPayload,
  fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis),
): Promise<BotConnectivityResult> {
  const invalid = validateBotIntegrationConfig(integration);
  if (invalid) {
    return invalid;
  }
  const platform = String(integration.platform ?? '');
  if (platform === 'feishu') {
    return testFeishuCredential(
      String(integration.feishu?.appId ?? '').trim(),
      String(integration.feishu?.appSecret ?? '').trim(),
      fetchImpl,
    );
  }
  return { ok: false, message: `暂不支持该平台（${platform || '未知'}）的连接测试` };
}
