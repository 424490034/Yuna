// info ACP 连接：spawn → initialize → session/new|load → sendPrompt（响应即终止）
// info stdout 单一有序 reader：方言预分类 → jsonrpc 分派；反向 RPC 权限上抛、其余 -32601 防死锁
// info stdin 串行硬约束：同一连接同时仅一个 in-flight prompt（队列职责归 service 层）

import type { ChildProcess } from 'node:child_process';
import type {
  AcpAuthMethod,
  AcpConfigOption,
  AcpModelInfo,
  AcpModeInfo,
  AcpPermissionOption,
  AcpPromptBlock,
  AcpSessionInit,
  CliSpawnSpec,
  NormalizedAcpUpdate,
} from '../../../shared/types/codeCliAcp';
import type { AcpProcessHandle } from './spawner';
import type { DialectClassification } from './dialect';

// info 握手请求携带的客户端能力：fs/terminal 全关（CLI 共享 cwd 自管，宿主不代理反向 RPC）
const CLIENT_CAPABILITIES = {
  fs: { read: false, write: false },
  terminal: false,
} as const;

// info 连接事件回调集
export interface AcpConnectionEvents {
  // info 规范化更新事件（update 流）
  onUpdate: (update: NormalizedAcpUpdate) => void;
  // info 权限请求上抛（respond 传 null 表示拒绝/取消）
  onPermissionRequest: (
    request: { toolCallId: string; kind: string; subject?: string; options: AcpPermissionOption[] },
    respond: (optionId: string | null) => void,
  ) => void;
  // info 子进程退出（意外退出触发 service 层 recovering）
  onExit: (code: number | null) => void;
  // info stderr 原始块（诊断日志）
  onStderr: (chunk: string) => void;
}

// info 创建连接的入参
export interface CreateAcpConnectionInput {
  // info CLI 标识（方言规则表查询键）
  cliId: string;
  // info spawn 规格
  spec: CliSpawnSpec;
  // info 握手超时（ms，按 CLI preset）
  handshakeTimeoutMs: number;
  // info 方言分类器（classify 类型与 dialect 模块一致）
  dialect: { classify: (cliId: string, line: string) => DialectClassification };
  // info 更新规范化函数
  normalize: (params: unknown) => NormalizedAcpUpdate;
  // info 事件回调
  events: AcpConnectionEvents;
  // info 测试注入：外部提供的进程句柄（缺省用 spawner 真实 spawn）
  spawnHandle?: AcpProcessHandle;
}

// info 连接接口
export interface AcpConnection {
  // info 握手（失败自动重试一次，两次失败抛错）
  initialize: () => Promise<{ protocolVersion: number; authMethods: AcpAuthMethod[] }>;
  // info 新会话（session/new，折叠 config/models/modes）
  newSession: (cwd: string, resumeMeta?: unknown) => Promise<AcpSessionInit>;
  // info 恢复会话（mode=meta 走 newSession+resumeMeta；load 走 session/load）
  loadSession: (sessionId: string, cwd: string, mode: 'meta' | 'load') => Promise<AcpSessionInit | null>;
  // info 发起回合（阻塞至 prompt 响应；并发调用直接拒绝）
  sendPrompt: (threadId: string, blocks: AcpPromptBlock[]) => Promise<{ stopReason: string }>;
  // info 中断当前回合（session/cancel）
  cancel: () => void;
  // info 配置项切换下发（T29 实测：session/set_config_option {sessionId, configId, value}）
  setConfigOption: (configId: string, value: string) => Promise<void>;
  // info 强杀进程树
  kill: () => Promise<void>;
  // info 底层进程句柄（注册表登记用）
  handle: AcpProcessHandle;
  // info 可写回调：update 派发（service 接线覆盖；null 回退构造期 events）
  onUpdate: ((update: NormalizedAcpUpdate) => void) | null;
  // info 可写回调：权限请求上抛（service 接线覆盖；null 回退构造期 events）
  onPermissionRequest:
    | ((
        request: { toolCallId: string; kind: string; subject?: string; options: AcpPermissionOption[] },
        respond: (optionId: string | null) => void,
      ) => void)
    | null;
  // info 可写回调：进程退出（service 接线覆盖；null 回退构造期 events）
  onExit: ((code: number | null) => void) | null;
}

// info jsonrpc 消息基础形状
interface JsonRpcMessage {
  jsonrpc?: string;
  id?: number | string;
  method?: string;
  result?: unknown;
  error?: { code: number; message: string };
  params?: unknown;
}

// info 创建 ACP 连接
export function createAcpConnection(input: CreateAcpConnectionInput): AcpConnection {
  // info 进程：测试注入句柄优先，否则真实 spawn（spawnImpl 仅为测试兼容别名）
  const handle: AcpProcessHandle =
    input.spawnHandle ??
    ((): AcpProcessHandle => {
      // info 延迟 require 避免 jest mock 边界与循环依赖
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { spawnAcpProcess } = require('./spawner') as typeof import('./spawner');
      return spawnAcpProcess(input.spec, process.platform);
    })();
  const child: ChildProcess = handle.child;

  // info 请求表：id → resolver（initialize/newSession/loadSession 共用）
  const pendingRequests = new Map<
    number | string,
    { resolve: (v: unknown) => void; reject: (e: Error) => void }
  >();
  // info 回合表：请求 id → resolve（stopReason 即终止）
  const pendingPrompts = new Map<number | string, { resolve: (r: { stopReason: string }) => void; reject: (e: Error) => void }>();
  // info stdin 串行标记
  let inFlightPrompt = false;
  // info 自增请求 id
  let nextId = 1;
  // info 当前会话 id（连接绑定单会话：newSession/loadSession 成功后设置，prompt/cancel 携带）
  let currentSessionId = '';

  // info 向 CLI 发送 jsonrpc 请求并等待响应
  function request<T>(method: string, params: unknown, timeoutMs?: number): Promise<T> {
    const id = nextId;
    nextId += 1;
    const payload = JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n';
    return new Promise<T>((resolve, reject) => {
      let timer: NodeJS.Timeout | null = null;
      if (timeoutMs !== undefined) {
        timer = setTimeout(() => {
          pendingRequests.delete(id);
          reject(new Error(`${method} timeout`));
        }, timeoutMs);
      }
      pendingRequests.set(id, {
        resolve: (v) => {
          if (timer) clearTimeout(timer);
          resolve(v as T);
        },
        reject: (e) => {
          if (timer) clearTimeout(timer);
          reject(e);
        },
      });
      child.stdin?.write(payload);
    });
  }

  // info 通知（无 id 无响应）
  function notify(method: string, params: unknown): void {
    child.stdin?.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  }

  // info 响应请求（回写 server-initiated 请求，防死锁）
  function respondRequest(id: number | string, result: unknown): void {
    child.stdin?.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
  }

  // info 响应错误（-32601：能力未实现）
  function respondMethodNotFound(id: number | string): void {
    child.stdin?.write(
      JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } }) + '\n',
    );
  }

  // info 折叠 session/new|load 响应为 AcpSessionInit（config_options/modes/models 形状兼容）
  function foldSessionInit(result: unknown): AcpSessionInit {
    const r = (result ?? {}) as Record<string, unknown>;
    const modelsRaw = r.models as { availableModels?: AcpModelInfo[]; currentModelId?: string } | undefined;
    const modesRaw = r.modes as { availableModes?: AcpModeInfo[]; currentModeId?: string } | undefined;
    return {
      acpSessionId: String(r.sessionId ?? ''),
      models: modelsRaw?.availableModels ?? [],
      currentModelId: modelsRaw?.currentModelId,
      modes: modesRaw?.availableModes ?? [],
      currentModeId: modesRaw?.currentModeId,
      configOptions: (Array.isArray(r.configOptions) ? r.configOptions : []) as AcpConfigOption[],
      authMethods: [],
    };
  }

  // info 连接自引用：service 接线覆盖可写事件回调（update/权限/exit），null 回退构造期 events
  let self: AcpConnection | null = null;

  // info stdout 单一有序 reader：逐行 → 方言预分类 → jsonrpc 分派
  let lineBuffer = '';
  child.stdout?.on('data', (chunk: Buffer) => {
    lineBuffer += chunk.toString('utf-8');
    let idx = lineBuffer.indexOf('\n');
    while (idx >= 0) {
      const line = lineBuffer.slice(0, idx).trim();
      lineBuffer = lineBuffer.slice(idx + 1);
      if (line) {
        handleLine(line);
      }
      idx = lineBuffer.indexOf('\n');
    }
  });

  // info stderr 透传（诊断日志）
  child.stderr?.on('data', (chunk: Buffer) => {
    input.events.onStderr(chunk.toString('utf-8'));
  });

  // info 退出事件（意外退出触发上层 recovering）
  child.once('exit', (code: number | null) => {
    (self?.onExit ?? input.events.onExit)(code);
  });

  // info 单行分派
  function handleLine(line: string): void {
    // info 方言预分类：absorb 信号在传输边界消耗，不进 jsonrpc
    const classified = input.dialect.classify(input.cliId, line);
    if (classified.action === 'absorb') {
      return;
    }
    let msg: JsonRpcMessage;
    try {
      msg = JSON.parse(line) as JsonRpcMessage;
    } catch {
      // info 非 jsonrpc 行（CLI 噪声）：忽略
      return;
    }
    if (msg.id !== undefined && (msg.result !== undefined || msg.error !== undefined) && msg.method === undefined) {
      // info 响应：优先认领回合表（prompt 响应即终止），否则通用请求表
      const prompt = pendingPrompts.get(msg.id);
      if (prompt) {
        pendingPrompts.delete(msg.id);
        inFlightPrompt = false;
        if (msg.error) {
          prompt.reject(new Error(msg.error.message));
        } else {
          const r = (msg.result ?? {}) as { stopReason?: string };
          prompt.resolve({ stopReason: r.stopReason ?? 'end_turn' });
        }
        return;
      }
      const pending = pendingRequests.get(msg.id);
      if (pending) {
        pendingRequests.delete(msg.id);
        if (msg.error) {
          pending.reject(new Error(msg.error.message));
        } else {
          pending.resolve(msg.result);
        }
      }
      return;
    }
    if (msg.id !== undefined && typeof msg.method === 'string') {
      // info server-initiated 请求：必须回写响应（防死锁）
      if (msg.method === 'session/request_permission') {
        const params = (msg.params ?? {}) as Record<string, unknown>;
        const options = (Array.isArray(params.options) ? params.options : []) as AcpPermissionOption[];
        // info 权限回调：service 接线覆盖优先（可写属性），未接线回退构造期 events
        const onPermission = self?.onPermissionRequest ?? input.events.onPermissionRequest;
        onPermission(
          {
            toolCallId: String(params.toolCallId ?? ''),
            kind: typeof params.kind === 'string' ? params.kind : '',
            subject: typeof params.subject === 'string' ? params.subject : undefined,
            options,
          },
          (optionId) => {
            respondRequest(msg.id as number | string, {
              outcome: optionId === null ? { outcome: 'cancelled' } : { outcome: 'selected', optionId },
            });
          },
        );
        return;
      }
      // info 其余反向请求（fs/terminal 等）立即 -32601
      respondMethodNotFound(msg.id);
      return;
    }
    if (msg.method === 'session/update') {
      // info 更新通知：规范化后派发（同一有序流保证先于 terminal 折叠；service 接线覆盖优先）
      (self?.onUpdate ?? input.events.onUpdate)(input.normalize(msg.params));
      return;
    }
    // info 其他通知：忽略
  }

  // info 连接对象（可写事件回调属性由 service 层接线覆盖）
  const conn: AcpConnection = {
    // info 握手：失败自动重试一次（两次失败上抛）
    initialize: async () => {
      const attempt = (): Promise<{ protocolVersion: number; authMethods: AcpAuthMethod[] }> =>
        request<{ protocolVersion: number; authMethods: AcpAuthMethod[] }>(
          'initialize',
          { protocolVersion: 1, clientCapabilities: CLIENT_CAPABILITIES },
          input.handshakeTimeoutMs,
        );
      try {
        return await attempt();
      } catch {
        return await attempt();
      }
    },
    // info 新会话（meta resume 复用本方法，resumeMeta 经 _meta 传递）
    newSession: async (cwd, resumeMeta) => {
      const params: Record<string, unknown> = {
        cwd,
        mcpServers: [],
        ...(resumeMeta !== undefined ? { _meta: resumeMeta } : {}),
      };
      const result = await request<unknown>('session/new', params, input.handshakeTimeoutMs);
      const init = foldSessionInit(result);
      currentSessionId = init.acpSessionId;
      return init;
    },
    // info 恢复会话：meta 走 newSession+resumeMeta（forkSession 必须——claude CLI 约束 --session-id 与 resume 组合时必须 fork）；load 走 session/load（保持 sid）
    loadSession: async (sessionId, cwd, mode) => {
      if (mode === 'meta') {
        const init = await request<unknown>(
          'session/new',
          { cwd, mcpServers: [], _meta: { claudeCode: { options: { resume: true, forkSession: true, sessionId } } } },
          input.handshakeTimeoutMs,
        );
        const folded = foldSessionInit(init);
        currentSessionId = folded.acpSessionId;
        return folded;
      }
      await request<unknown>('session/load', { sessionId, cwd, mcpServers: [] }, input.handshakeTimeoutMs);
      currentSessionId = sessionId;
      return null;
    },
    // info 发起回合：stdin 串行硬约束（并发直接拒绝，队列归 service 层）
    sendPrompt: async (threadId, blocks) => {
      if (inFlightPrompt) {
        throw new Error('connection already has an in-flight prompt');
      }
      inFlightPrompt = true;
      const id = nextId;
      nextId += 1;
      const payload = JSON.stringify({ jsonrpc: '2.0', id, method: 'session/prompt', params: { sessionId: currentSessionId, prompt: blocks } }) + '\n';
      return new Promise<{ stopReason: string }>((resolve, reject) => {
        pendingPrompts.set(id, { resolve, reject });
        child.stdin?.write(payload);
      });
    },
    // info 中断当前回合
    cancel: () => {
      notify('session/cancel', { sessionId: currentSessionId });
    },
    // info 配置项切换（T29 实测回填：claude adapter session/set_config_option {sessionId, configId, value}）
    setConfigOption: async (configId, value) => {
      await request<unknown>('session/set_config_option', { sessionId: currentSessionId, configId, value }, input.handshakeTimeoutMs);
    },
    // info 强杀进程树
    kill: () => handle.kill(),
    // info 进程句柄
    handle,
    // info 可写事件回调初始 null（回退构造期 events，service 接线后覆盖）
    onUpdate: null,
    onPermissionRequest: null,
    onExit: null,
  };
  self = conn;
  return conn;
}
