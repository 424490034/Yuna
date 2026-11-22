// info nodeServer HTTP 客户端：chat/stream / inspect / sessions / settings / provider 播种
import * as fs from 'fs';
import * as path from 'path';

// info ready.json 就绪信息（start:debug 写入）
export interface ReadyInfo {
  pid: number;
  cdpPort: number;
  inspectPort: number;
  servePort: number;
  startedAt: string;
}

// info ready.json 固定路径（与 src/main/utils/debugReady.ts 约定一致）
const READY_FILE = path.resolve(
  process.cwd(),
  'node_modules/.cache/yuna-debug/ready.json',
);

// info 轮询等待应用就绪并返回端口信息
export async function waitForAppReady(timeoutMs = 180000): Promise<ReadyInfo> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const raw = fs.readFileSync(READY_FILE, 'utf-8');
      const info = JSON.parse(raw) as ReadyInfo;
      if (info.servePort && info.cdpPort) return info;
    } catch {
      // 文件不存在或未写完整，继续等
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('等待 ready.json 超时');
}

// info 清理残留就绪标记
export function clearReadyFile(): void {
  try {
    fs.rmSync(READY_FILE, { force: true });
  } catch {
    // 忽略清理失败
  }
}

// info 默认请求超时（防止服务端僵死时 fetch 永久挂起拖垮整个编排）
const REQUEST_TIMEOUT_MS = 20_000;

// info POST json 到 nodeServer（统一 /api 前缀；请求体即 handler 的 requestBody.body，无需额外包一层）
export async function postApi<T>(
  servePort: number,
  urlPath: string,
  body: unknown,
): Promise<T> {
  const res = await fetch(`http://127.0.0.1:${servePort}/api${urlPath}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(
      `POST ${urlPath} 失败 ${res.status}: ${text.slice(0, 300)}`,
    );
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    // info SSE 或非 JSON 响应原样返回
    return text as unknown as T;
  }
}

// info GET json 到 nodeServer
export async function getApi<T>(
  servePort: number,
  urlPath: string,
): Promise<T> {
  const res = await fetch(`http://127.0.0.1:${servePort}/api${urlPath}`, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`GET ${urlPath} 失败 ${res.status}: ${text.slice(0, 300)}`);
  }
  return JSON.parse(text) as T;
}

// ---------- Edge 设置 ----------

export interface EdgeSettingsDTO {
  homeUrl: string;
  networkFilterEnabled: boolean;
  allowedDomains: string[];
  deniedDomains: string[];
  [key: string]: unknown;
}

// info 更新 Edge Electron 设置（handler 从 requestBody.body.data 取补丁）
export async function updateSettings(
  servePort: number,
  patch: Partial<EdgeSettingsDTO>,
): Promise<void> {
  await postApi(servePort, '/edge/electron/settings/update', { data: patch });
}

// ---------- 模型账户播种 ----------

// info Provider 账户（listAccounts 返回条目的 e2e 关注子集）
export interface ProviderAccountLite {
  id: string;
  label?: string;
  enabled?: boolean;
  isDefault?: boolean;
  model?: string;
  baseUrl?: string;
}

// info 播种 E2E Mock Provider 账户（vendorId=custom, 协议 openai-completions）
export async function seedMockProvider(
  servePort: number,
  mockBaseUrl: string,
): Promise<void> {
  const account = {
    id: 'e2e-mock',
    vendorId: 'custom',
    label: 'E2E Mock Provider',
    authMode: 'api_key',
    baseUrl: mockBaseUrl,
    apiProtocol: 'openai-completions',
    model: 'e2e-mock',
  };
  await postApi(servePort, '/openclaw/provider-accounts', {
    method: 'POST',
    account,
    apiKey: 'sk-e2e-mock',
  });
}

// info 拉取 Provider 账户快照（GET 语义：accounts + statuses 一次返回）
export interface ProviderSnapshotResult {
  accounts: ProviderAccountLite[];
  // info key 富化列表（含 hasKey，用于挑选真实账户）
  statuses: Array<{ id?: string; hasKey?: boolean }>;
}

// info 拉取 Provider 账户快照
export async function listProviderAccounts(
  servePort: number,
): Promise<ProviderSnapshotResult> {
  const result = await getApi<{
    success?: boolean;
    data?: {
      accounts?: ProviderAccountLite[];
      statuses?: Array<{ id?: string; hasKey?: boolean }>;
    };
  }>(servePort, '/openclaw/provider-accounts/snapshot');
  if (result?.data?.accounts) {
    return {
      accounts: result.data.accounts,
      statuses: result.data.statuses ?? [],
    };
  }
  throw new Error(
    `provider-accounts/snapshot 返回异常: ${JSON.stringify(result).slice(0, 300)}`,
  );
}

// ---------- IDE Yuna 对话 RPC ----------

// info IDE 对话/设置等窗口作用域 RPC（nodeServer 返回 {ok,...}，部分路由包裹 data）
export async function ideRpc<T>(
  servePort: number,
  action: string,
  args: unknown[],
  yunaWinId: string,
): Promise<T & { ok?: boolean; error?: string }> {
  const result = await postApi<
    | ({ ok?: boolean; error?: string } & T)
    | { data?: { ok?: boolean; error?: string } & T }
  >(servePort, '/ide/chat/rpc', { action, args, yunaWinId });
  const payload = (
    'data' in result && result.data ? result.data : result
  ) as T & {
    ok?: boolean;
    error?: string;
  };
  if (payload.ok === false) {
    throw new Error(`ideRpc ${action} 失败: ${payload.error ?? 'unknown'}`);
  }
  return payload;
}

// info 写入本地 Mock 模型（IDE 设置）并把默认模型指向 e2e-mock
export async function configureMockIdeModel(
  servePort: number,
  baseUrl: string,
): Promise<void> {
  const result = await postApi<{ ok?: boolean; error?: string }>(
    servePort,
    '/ide/settings/rpc',
    {
      action: 'set',
      settings: {
        models: {
          defaultModel: 'e2e-mock',
          providers: [
            {
              id: 'e2e-mock-provider',
              displayName: 'E2E Mock Provider',
              paradigm: 'openai',
              apiKey: 'sk-e2e-mock',
              baseURL: baseUrl,
            },
          ],
          entries: [
            {
              id: 'e2e-mock',
              providerId: 'e2e-mock-provider',
              displayName: 'E2E Mock Model',
              requestName: 'e2e-mock',
            },
          ],
        },
      },
    },
  );
  if (result.ok === false) {
    throw new Error(`写入 Mock 模型失败: ${result.error ?? 'unknown'}`);
  }
}

// ---------- 会话与对话 ----------

// info 新建 Edge AI 会话，返回 conversationId
export async function createAiSession(
  servePort: number,
  title?: string,
): Promise<string> {
  const result = await postApi<{ data?: { session?: { id?: string } } }>(
    servePort,
    '/edge/ai/sessions/create',
    { title: title ?? 'E2E' },
  );
  const id = result?.data?.session?.id;
  if (!id) {
    throw new Error(
      `sessions/create 未返回会话 ID: ${JSON.stringify(result).slice(0, 300)}`,
    );
  }
  return id;
}

export interface StreamChatResult {
  data?: { topicId?: string };
  success?: boolean;
  error?: string;
}

// info 发起流式对话（立即返回 topicId）
export async function chatStream(
  servePort: number,
  params: {
    message: string;
    conversationId?: string;
    permissionMode?: string;
    modelId?: string;
    tabId?: string;
  },
): Promise<{ topicId: string }> {
  const result = await postApi<StreamChatResult>(
    servePort,
    '/edge/ai/chat/stream',
    params,
  );
  if (!result?.data?.topicId) {
    throw new Error(
      `chat/stream 未返回 topicId: ${JSON.stringify(result).slice(0, 300)}`,
    );
  }
  return { topicId: result.data.topicId };
}

// ---------- Inspect 快照 ----------

export interface ExecutionSnapshot {
  executionId: string;
  status: string;
  awaitingApproval?: boolean;
  finalMessage?: { role?: string; content?: unknown };
}

export interface TopicSnapshot {
  topicId: string;
  status: string;
  executions: ExecutionSnapshot[];
}

// info 查询话题快照
export async function inspectTopic(
  servePort: number,
  topicId: string,
): Promise<TopicSnapshot | null> {
  const result = await postApi<{ data?: { snapshot?: TopicSnapshot | null } }>(
    servePort,
    '/edge/ai/chat/inspect',
    { topicId },
  );
  return result?.data?.snapshot ?? null;
}

// info 轮询至话题完成（done/error），返回终态快照序列
export async function waitChatDone(
  servePort: number,
  topicId: string,
  timeoutMs = 120000,
): Promise<TopicSnapshot> {
  const deadline = Date.now() + timeoutMs;
  let last: TopicSnapshot | null = null;
  while (Date.now() < deadline) {
    last = await inspectTopic(servePort, topicId);
    if (last && (last.status === 'done' || last.status === 'error'))
      return last;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(
    `对话超时未完成: topic=${topicId}, lastStatus=${last?.status ?? 'unknown'}`,
  );
}

// ---------- 会话查询 ----------

// info 持久化消息（结构宽松：仅取断言所需字段）
export interface PersistPart {
  type?: string;
  text?: string;
  toolName?: string;
  toolCallId?: string;
  state?: string;
  output?: unknown;
  input?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface PersistMessage {
  id?: string;
  role?: string;
  parts?: PersistPart[];
  content?: unknown;
  [key: string]: unknown;
}

export interface SessionDetail {
  meta: unknown | null;
  // info 会话消息树（后端嵌套结构：messages[].message 为持久化消息本体）
  messages: {
    messages: Array<{ message: PersistMessage }>;
    activeNodeId: string | null;
    total: number;
  } | null;
}

// info 获取会话详情（含持久化消息；nodeServer 路由统一 POST，响应包裹在 data 字段内）
export async function getSessionDetail(
  servePort: number,
  conversationId: string,
): Promise<SessionDetail> {
  const result = await postApi<{ data?: SessionDetail }>(
    servePort,
    '/edge/ai/sessions/get',
    { conversationId },
  );
  return result?.data ?? { meta: null, messages: null };
}

// info 清空会话
export async function clearSession(
  servePort: number,
  conversationId: string,
): Promise<void> {
  await postApi(servePort, '/edge/ai/sessions/clear', { conversationId });
}

// info yuna 线程消息（ide-chat RPC 返回的 IdeChatMessage 轻量视图）
export interface YunaChatMessageLite {
  // info 消息角色
  role?: string;
  // info 文本或结构化内容
  content?: unknown;
  // info 结构化片段（工具调用名等）
  parts?: PersistPart[];
  // info 其余消息字段原样保留
  [key: string]: unknown;
}

// info 读取 yuna 线程消息（E2E UI 模式替代旧 Edge 会话明细查询）
export async function getYunaThreadMessages(
  servePort: number,
  threadId: string,
): Promise<YunaChatMessageLite[]> {
  const result = await postApi<{
    ok?: boolean;
    messages?: YunaChatMessageLite[];
  }>(servePort, '/ide/chat/rpc', {
    action: 'threads:messages',
    args: [threadId],
  });
  return result?.messages ?? [];
}

// info Edge 会话列表条目（id + 标题 + 时间，按需扩展）
export interface EdgeSessionMetaLite {
  id?: string;
  conversationId?: string;
  title?: string;
  createdAt?: string;
  updatedAt?: string;
  [key: string]: unknown;
}

// info 列出全部 Edge AI 会话（UI 模式用例定位新会话用）
export async function listEdgeSessions(
  servePort: number,
): Promise<EdgeSessionMetaLite[]> {
  const result = await postApi<{ data?: { sessions?: EdgeSessionMetaLite[] } }>(
    servePort,
    '/edge/ai/sessions/list',
    {},
  );
  return result?.data?.sessions ?? [];
}
