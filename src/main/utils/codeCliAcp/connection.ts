// info ACP 连接：spawn → initialize → session/new|load → sendPrompt（响应即终止）
// info stdout 单一有序 reader：方言预分类 → jsonrpc 分派；反向 RPC 权限上抛、terminal/* 委托、其余 -32601 防死锁
// info stdin 串行硬约束：同一连接同时仅一个 in-flight prompt（队列职责归 service 层）

import type { ChildProcess } from 'node:child_process';
import type {
  AcpAuthMethod,
  AcpConfigOption,
  AcpElicitationForm,
  AcpElicitationResponsePayload,
  AcpElicitationValue,
  AcpModelInfo,
  AcpMcpServer,
  AcpModeInfo,
  AcpPermissionOption,
  AcpPromptBlock,
  AcpSessionInit,
  CliSpawnSpec,
  NormalizedAcpUpdate,
} from '../../../shared/types/codeCliAcp';
import { buildElicitationInitialValues, normalizeAcpElicitation } from './acpElicitationCore';
import type { AcpProcessHandle } from './spawner';
import type { DialectClassification } from './dialect';
import { computeInitBudget } from './init-budget';
import { negotiateClientCapabilities } from './client-capabilities';
import { getAcpClientInfo } from './client-info';
import { deriveModelsFromConfigOptions, deriveModesFromConfigOptions, normalizeConfigOptions } from './config-catalog';
import { isNpxPackageCached as defaultIsNpxPackageCached } from './npx-cache';
import { OrderedUpdateBatcher } from './orderedUpdateBatcher';
import { StdinDrainWriter } from './stdinDrainWriter';
import { TerminalDelegate } from './terminal-delegate';
import { stringifyJsonLine } from '../ai/utils/jsonLineCore';
import type { TerminalCreateParams, TerminalProcess } from './terminal-delegate';
import { spawnTerminalProcess } from './terminal-spawn';

// info 客户端能力由能力协商决定（见 negotiateClientCapabilities：声明 terminal，fs 关闭）

// info 终端 wait_for_exit 超时（ms）：长驻命令（dev server/watch）不无限阻塞回合
const TERMINAL_WAIT_TIMEOUT_MS = 30 * 60_000;

// info 单行缓冲硬上限（字节）：超长未换行数据按连接失效收敛，防内存无界增长
const MAX_LINE_BUFFER_BYTES = 64 * 1024 * 1024;

// info [acp-timing] 阶段耗时日志（仅 YUNA_ACP_TIMING=1 时输出）
const acpTimingLog = (stage: string, extra?: string): void => {
  if (process.env.YUNA_ACP_TIMING !== '1') return;
  // eslint-disable-next-line no-console
  console.warn(`[acp-timing] ${new Date().toISOString()} ${stage}${extra ? ` ${extra}` : ''}`);
};
// info [acp-timing] 阶段起止耗时测量（返回结束打点函数）
const acpTimingStart = (stage: string): (() => void) => {
  const startedAt = Date.now();
  return () => acpTimingLog(stage, `+${Date.now() - startedAt}ms`);
};

// info elicitation 请求（服务端 → 客户端表单）
export interface AcpElicitationRequest {
  // info 请求 id（JSON-RPC id，回传应答时使用）
  requestId: string;
  // info 表单投影（去重后）
  form: AcpElicitationForm;
  // info 初始值（默认值）
  initialValues: Record<string, AcpElicitationValue>;
  // info 超时毫秒数（宿主可指定；缺省由 service 兜底）
  timeoutMs?: number;
}

// info elicitation 应答回调
export type AcpElicitationRespond = (response: AcpElicitationResponsePayload) => void;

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
  // info elicitation 表单请求（可选：未接线时回传 cancel，防宿主永久等待）
  onElicitationRequest?: (request: AcpElicitationRequest, respond: AcpElicitationRespond) => void;
}

// info 创建连接的入参
export interface CreateAcpConnectionInput {
  // info CLI 标识（方言规则表查询键）
  cliId: string;
  // info spawn 规格
  spec: CliSpawnSpec;
  // info 握手超时（ms，按 CLI preset）
  handshakeTimeoutMs: number;
  // info 随 session/new|load 下发的平台 MCP server 声明
  mcpServers?: AcpMcpServer[];
  // info 测试注入：判定 npx 包缓存条目是否已存在（缺省不可判定 → 稳态预算）
  isNpxPackageCached?: (spec: { command: string; args: string[] }) => boolean | undefined;
  // info 测试注入：委托终端 spawn（缺省走真实 child_process 实现）
  terminalSpawn?: (params: TerminalCreateParams) => TerminalProcess;
  // info 方言分类器（classify 类型与 dialect 模块一致）
  dialect: { classify: (cliId: string, line: string) => DialectClassification };
  // info 更新规范化函数
  normalize: (params: unknown) => NormalizedAcpUpdate;
  // info 事件回调
  events: AcpConnectionEvents;
  // info 测试注入：外部提供的进程句柄（缺省用 spawner 真实 spawn）
  spawnHandle?: AcpProcessHandle;
  // info update 合帧窗口（ms；缺省 12，落在 8-16 区间，0/非法回退缺省）
  updateBatchMs?: number;
  // info update 积压硬上限（缺省 2048，达到即冲刷，防内存无界增长）
  maxPendingUpdates?: number;
  // info update 高水位（缺省 256，达到即暂停 stdout 施加背压）
  updateHighWater?: number;
  // info 单回合超时（ms；0 或缺省表示不启用，由上层看门狗兜底）
  promptTimeoutMs?: number;
}

// info 连接接口
export interface AcpConnection {
  // info 握手（失败自动重试一次，两次失败抛错）
  initialize: () => Promise<{ protocolVersion: number; authMethods: AcpAuthMethod[] }>;
  // info 认证（session/authenticate，methodId 取自握手 auth_methods）
  authenticate: (methodId: string) => Promise<void>;
  // info 分叉会话（session/fork，派生新 sid）
  forkSession: (sessionId: string, cwd: string) => Promise<{ acpSessionId: string }>;
  // info 会话列举（session/list）
  listSessions: () => Promise<unknown>;
  // info 关闭会话（session/close）
  closeSession: (sessionId: string) => Promise<void>;
  // info 扩展请求（ext_request）
  extRequest: (method: string, params: unknown) => Promise<unknown>;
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
  // info 可写回调：elicitation 表单请求（service 接线覆盖；null 回退构造期 events）
  onElicitationRequest: ((request: AcpElicitationRequest, respond: AcpElicitationRespond) => void) | null;
  // info 可写回调：进程退出（service 接线覆盖；null 回退构造期 events）
  onExit: ((code: number | null) => void) | null;
  // info 可写回调：stderr 透传（service 接线覆盖；null 回退构造期 events）
  onStderr: ((chunk: string) => void) | null;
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

// info 归一终端 env：兼容数组 [{name,value}] 与对象两种 wire 形状
function normalizeTerminalEnv(raw: unknown): Record<string, string> | undefined {
  if (Array.isArray(raw)) {
    const out: Record<string, string> = {};
    for (const item of raw) {
      if (typeof item === 'object' && item !== null) {
        const entry = item as { name?: unknown; value?: unknown };
        if (typeof entry.name === 'string' && typeof entry.value === 'string') {
          out[entry.name] = entry.value;
        }
      }
    }
    return out;
  }
  if (typeof raw === 'object' && raw !== null) {
    return raw as Record<string, string>;
  }
  return undefined;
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
    { method: string; resolve: (v: unknown) => void; reject: (e: Error) => void }
  >();
  // info 回合表：请求 id → resolve（stopReason 即终止）
  const pendingPrompts = new Map<number | string, { resolve: (r: { stopReason: string }) => void; reject: (e: Error) => void }>();
  // info stdin 串行标记
  let inFlightPrompt = false;
  // info 自增请求 id
  let nextId = 1;
  // info 当前会话 id（连接绑定单会话：newSession/loadSession 成功后设置，prompt/cancel 携带）
  let currentSessionId = '';
  // info [acp-timing] 临时插桩：回合发送时刻与首个 update 打点标记
  let promptTurnStartedAt = 0;
  let promptTurnFirstUpdateLogged = false;

  // info 连接自引用：service 接线覆盖可写事件回调（update/权限/exit），null 回退构造期 events
  let self: AcpConnection | null = null;

  // info stdout 是否已被背压暂停
  let stdoutPaused = false;

  // info 暂停 stdout（update 积压越过高水位时调用，阻止继续读入）
  function pauseStdout(): void {
    const out = child.stdout;
    if (!out || stdoutPaused) {
      return;
    }
    try {
      out.pause();
      stdoutPaused = true;
    } catch {
      // info 流已关闭：忽略
    }
  }

  // info 恢复 stdout（合帧冲刷清空积压后调用）
  function resumeStdout(): void {
    const out = child.stdout;
    if (!out || !stdoutPaused) {
      return;
    }
    stdoutPaused = false;
    try {
      out.resume();
    } catch {
      // info 流已关闭：忽略
    }
  }

  // info update 合帧器：按序批量派发；越线暂停 stdout，冲刷后恢复
  const updateBatcher = new OrderedUpdateBatcher<NormalizedAcpUpdate>({
    dispatch: (update) => (self?.onUpdate ?? input.events.onUpdate)(update),
    intervalMs: input.updateBatchMs,
    maxPending: input.maxPendingUpdates,
    highWater: input.updateHighWater,
    onHighWater: pauseStdout,
    onDrained: resumeStdout,
  });

  // info stdin 排水写：缓冲满时按序排队，drain 后继续；越界拒绝防内存上涨
  const stdinWriter = new StdinDrainWriter({
    stream: child.stdin ?? null,
  });

  // info 向 CLI 发送 jsonrpc 请求并等待响应
  function request<T>(method: string, params: unknown, timeoutMs?: number): Promise<T> {
    const id = nextId;
    nextId += 1;
    const payload = stringifyJsonLine({ jsonrpc: '2.0', id, method, params }) + '\n';
    return new Promise<T>((resolve, reject) => {
      let timer: NodeJS.Timeout | null = null;
      if (timeoutMs !== undefined) {
        timer = setTimeout(() => {
          pendingRequests.delete(id);
          reject(new Error(`${method} timeout`));
        }, timeoutMs);
      }
      pendingRequests.set(id, {
        method,
        resolve: (v) => {
          if (timer) clearTimeout(timer);
          resolve(v as T);
        },
        reject: (e) => {
          if (timer) clearTimeout(timer);
          reject(e);
        },
      });
      // info stdin 排水写失败（流不可用/积压越界）：立即收敛本次请求，防永久等待
      if (!stdinWriter.write(payload)) {
        pendingRequests.delete(id);
        if (timer) clearTimeout(timer);
        reject(new Error(`${method} stdin write failed`));
      }
    });
  }

  // info 通知（无 id 无响应）
  function notify(method: string, params: unknown): void {
    stdinWriter.write(stringifyJsonLine({ jsonrpc: '2.0', method, params }) + '\n');
  }

  // info 响应请求（回写 server-initiated 请求，防死锁）
  function respondRequest(id: number | string, result: unknown): void {
    stdinWriter.write(stringifyJsonLine({ jsonrpc: '2.0', id, result }) + '\n');
  }

  // info 响应错误（-32601：能力未实现）
  function respondMethodNotFound(id: number | string): void {
    stdinWriter.write(
      stringifyJsonLine({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found' } }) + '\n',
    );
  }

  // info 响应错误（-32603：内部错误，含未知终端 id 等）
  function respondError(id: number | string, message: string): void {
    stdinWriter.write(
      stringifyJsonLine({ jsonrpc: '2.0', id, error: { code: -32603, message } }) + '\n',
    );
  }

  // info 委托终端注册表：spawn 缺省走真实 child_process（cwd 回退 spec.cwd）
  const terminalDelegate = new TerminalDelegate({
    spawn: input.terminalSpawn ?? ((p) => spawnTerminalProcess(p, input.spec.cwd)),
  });

  // info 处理 terminal/* 反向 RPC（create/output/wait_for_exit/kill/release）
  function handleTerminalRequest(msg: JsonRpcMessage): void {
    const id = msg.id as number | string;
    const params = (msg.params ?? {}) as Record<string, unknown>;
    const terminalId = typeof params.terminalId === 'string' ? params.terminalId : '';
    try {
      if (msg.method === 'terminal/create') {
        const created = terminalDelegate.create({
          command: String(params.command ?? ''),
          args: Array.isArray(params.args) ? (params.args as string[]) : undefined,
          cwd: typeof params.cwd === 'string' ? params.cwd : undefined,
          env: normalizeTerminalEnv(params.env),
          outputByteLimit: typeof params.outputByteLimit === 'number' ? params.outputByteLimit : undefined,
        });
        respondRequest(id, { terminalId: created });
        return;
      }
      if (msg.method === 'terminal/output') {
        respondRequest(id, terminalDelegate.output(terminalId));
        return;
      }
      if (msg.method === 'terminal/wait_for_exit') {
        // info 异步等待退出并回写（不阻塞 stdout reader；超时回写错误防永久挂起）
        void terminalDelegate.wait(terminalId, TERMINAL_WAIT_TIMEOUT_MS).then(
          (exit) => respondRequest(id, { exitStatus: exit }),
          (e: Error) => respondError(id, e.message),
        );
        return;
      }
      if (msg.method === 'terminal/kill') {
        terminalDelegate.kill(terminalId);
        respondRequest(id, {});
        return;
      }
      if (msg.method === 'terminal/release') {
        terminalDelegate.release(terminalId);
        respondRequest(id, {});
        return;
      }
      respondMethodNotFound(id);
    } catch (e) {
      respondError(id, (e as Error).message);
    }
  }

  // info 折叠 session/new|load 响应为 AcpSessionInit（config_options/modes/models 形状兼容）
  function foldSessionInit(result: unknown): AcpSessionInit {
    const r = (result ?? {}) as Record<string, unknown>;
    const modelsRaw = r.models as { availableModels?: AcpModelInfo[]; currentModelId?: string } | undefined;
    const modesRaw = r.modes as { availableModes?: AcpModeInfo[]; currentModeId?: string } | undefined;
    const configOptions = (Array.isArray(r.configOptions) ? r.configOptions : []) as AcpConfigOption[];
    // info 归一配置项；会话未携带模型/模式目录时从配置项派生补齐
    const normalizedOptions = normalizeConfigOptions(configOptions);
    let models = modelsRaw?.availableModels ?? [];
    let currentModelId = modelsRaw?.currentModelId;
    if (models.length === 0) {
      const derived = deriveModelsFromConfigOptions(normalizedOptions);
      models = derived.models;
      currentModelId = currentModelId ?? derived.currentModelId;
    }
    let modes = modesRaw?.availableModes ?? [];
    let currentModeId = modesRaw?.currentModeId;
    // info 部分 adapter（claude-agent-acp）上报模式时不带 available 字段，
    // info 前端按 available 过滤会把这些模式全部丢弃导致模式选择器不渲染；此处补齐为可用
    modes = modes.map((mode) => ({ ...mode, available: mode.available !== false }));
    if (modes.length === 0) {
      const derived = deriveModesFromConfigOptions(normalizedOptions);
      modes = derived.modes;
      currentModeId = currentModeId ?? derived.currentModeId;
    }
    return {
      acpSessionId: String(r.sessionId ?? ''),
      models,
      currentModelId,
      modes,
      currentModeId,
      configOptions,
      authMethods: [],
    };
  }

  // info 进程退出标记（exit/error 只收敛一次）
  let exitNotified = false;

  // info 收敛全部在途 Promise（进程退出/启动失败时调用，避免永久悬挂）
  function rejectPending(reason: Error): void {
    inFlightPrompt = false;
    for (const [id, pending] of pendingPrompts) {
      pendingPrompts.delete(id);
      pending.reject(reason);
    }
    for (const [id, pending] of pendingRequests) {
      pendingRequests.delete(id);
      pending.reject(reason);
    }
  }

  // info 进程退出统一收敛：先冲刷积压 update，再通知上层，最后拒绝在途 Promise
  function notifyExit(code: number | null): void {
    if (exitNotified) {
      return;
    }
    exitNotified = true;
    updateBatcher.flush();
    (self?.onExit ?? input.events.onExit)(code);
    rejectPending(new Error('CLI process exited before responding'));
    updateBatcher.dispose();
  }

  // info 方言信号结算：CLI 以非标准 session_end 收尾时结算在途 prompt（否则永久等待）
  function resolveInFlightPrompt(stopReason: string): void {
    if (pendingPrompts.size === 0) {
      return;
    }
    const entries = [...pendingPrompts.entries()];
    pendingPrompts.clear();
    inFlightPrompt = false;
    for (const [, pending] of entries) {
      pending.resolve({ stopReason });
    }
  }

  // info stdout 单一有序 reader：逐行 → 方言预分类 → jsonrpc 分派
  let lineBuffer = '';
  child.stdout?.on('data', (chunk: Buffer) => {
    lineBuffer += chunk.toString('utf-8');
    // info 超长单行防护：无法在硬上限内完成分帧时按连接失效收敛，防内存无界
    if (lineBuffer.length > MAX_LINE_BUFFER_BYTES) {
      lineBuffer = '';
      notifyExit(null);
      return;
    }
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

  // info stderr 透传：events（诊断日志）始终触发；service 接线的 onStderr（累积）额外触发
  child.stderr?.on('data', (chunk: Buffer) => {
    const text = chunk.toString('utf-8');
    input.events.onStderr(text);
    self?.onStderr?.(text);
  });

  // info 退出事件（意外退出触发上层 error 收敛；同时拒绝在途请求/回合，防永久等待）
  child.once('exit', (code: number | null) => {
    notifyExit(code);
  });
  // info spawn 失败/管道错误（ENOENT/EPIPE 只触发 error 不触发 exit）：同样收敛
  child.once('error', (error: Error) => {
    rejectPending(error);
    notifyExit(null);
  });

  // info 单行分派
  function handleLine(line: string): void {
    // info 方言预分类：absorb 信号在传输边界消耗，不进 jsonrpc
    const classified = input.dialect.classify(input.cliId, line);
    if (classified.action === 'absorb') {
      // info 会话终止信号：先冲刷积压 update，再结算在途回合（部分 CLI 以此收尾而非返回 prompt 响应）
      if (classified.signal === 'session_end') {
        updateBatcher.flush();
        resolveInFlightPrompt('end_turn');
      }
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
      // info 响应：先冲刷此前积压的 update，保证「update 先于回合终止」的有序语义
      updateBatcher.flush();
      // info 响应：优先认领回合表（prompt 响应即终止），否则通用请求表
      const prompt = pendingPrompts.get(msg.id);
      if (prompt) {
        pendingPrompts.delete(msg.id);
        inFlightPrompt = false;
        if (msg.error) {
          // info [acp-timing] 保留 JSON-RPC 错误详情（仅 YUNA_ACP_TIMING=1 时输出）
          if (process.env.YUNA_ACP_TIMING === '1') {
            // eslint-disable-next-line no-console
            console.warn('[acp-timing] prompt:error', JSON.stringify(msg.error));
          }
          prompt.reject(toJsonRpcError(msg.error));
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
          // info [acp-timing] 保留 JSON-RPC 错误详情（仅 YUNA_ACP_TIMING=1 时输出）
          if (process.env.YUNA_ACP_TIMING === '1') {
            // eslint-disable-next-line no-console
            console.warn(`[acp-timing] request:error ${pending.method}`, JSON.stringify(msg.error));
          }
          pending.reject(toJsonRpcError(msg.error));
        } else {
          pending.resolve(msg.result);
        }
      }
      return;
    }
    if (msg.id !== undefined && typeof msg.method === 'string') {
      // info server-initiated 请求：先冲刷积压 update，保证「update 先于反向请求」的有序语义
      updateBatcher.flush();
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
      // info elicitation 反向请求：投影为表单上抛；无法投影（url/空表单）时回传 cancel 防宿主挂起
      if (msg.method === 'elicitation/create' || msg.method === 'unstable_createElicitation') {
        const params = (msg.params ?? {}) as Record<string, unknown>;
        const normalized = normalizeAcpElicitation({
          mode: typeof params.mode === 'string' ? params.mode : undefined,
          message: typeof params.message === 'string' ? params.message : '',
          requestedSchema: params.requestedSchema,
          timeoutMs: typeof params.timeoutMs === 'number' ? params.timeoutMs : undefined,
          url: typeof params.url === 'string' ? params.url : undefined,
        });
        const handler =
          self?.onElicitationRequest ?? input.events.onElicitationRequest ?? null;
        if (!normalized.form || !handler) {
          respondRequest(msg.id as number | string, { action: 'cancel' });
          return;
        }
        handler(
          {
            requestId: String(msg.id),
            form: normalized.form,
            initialValues: buildElicitationInitialValues(normalized.form),
            timeoutMs: typeof params.timeoutMs === 'number' ? params.timeoutMs : undefined,
          },
          (response) => respondRequest(msg.id as number | string, response),
        );
        return;
      }
      // info 委托终端反向请求：terminal/* 交由终端注册表处理
      if (msg.method.startsWith('terminal/')) {
        handleTerminalRequest(msg);
        return;
      }
      // info 其余反向请求（fs 等，本端未实现）立即 -32601
      respondMethodNotFound(msg.id);
      return;
    }
    if (msg.method === 'session/update') {
      // info [acp-timing] 临时插桩：首个 update 到达耗时（宿主视角首字延迟）
      if (promptTurnStartedAt > 0 && !promptTurnFirstUpdateLogged) {
        promptTurnFirstUpdateLogged = true;
        acpTimingLog('prompt:first-update', `+${Date.now() - promptTurnStartedAt}ms`);
      }
      // info 更新通知：规范化后进入有序合帧队列（8-16ms 批量派发，保持入队顺序）
      updateBatcher.enqueue(input.normalize(msg.params));
      return;
    }
    // info 其他通知：忽略
  }

  // info 构造带 JSON-RPC 错误码的 Error：code/data 必须保留，
// info 否则上层只能靠文案匹配判定错误类型（会话失效/鉴权等无法结构化区分）
function toJsonRpcError(error: { code?: number; message: string; data?: unknown }): Error {
  const err = new Error(error.message);
  if (typeof error.code === 'number') {
    (err as Error & { code?: number }).code = error.code;
  }
  if (error.data !== undefined) {
    (err as Error & { data?: unknown }).data = error.data;
  }
  return err;
}

// info 连接对象（可写事件回调属性由 service 层接线覆盖）
  const conn: AcpConnection = {
    // info 握手：失败自动重试一次（两次失败上抛）
    initialize: async () => {
      // info initialize 预算：与一期 handshakeTimeoutMs 取较大值（npx 首装可能需冷启动预算）
      const initBudget = computeInitBudget(
        { command: input.spec.command, args: input.spec.args, env: input.spec.env },
        { isNpxPackageCached: input.isNpxPackageCached ?? defaultIsNpxPackageCached },
      );
      // info 冷启动才叠加预算；非冷启动保持一期 per-CLI 握手超时不变
      const initTimeoutMs = initBudget.coldStart
        ? Math.max(input.handshakeTimeoutMs, initBudget.timeoutMs)
        : input.handshakeTimeoutMs;
      const attempt = (): Promise<{ protocolVersion: number; authMethods: AcpAuthMethod[] }> =>
        request<{ protocolVersion: number; authMethods: AcpAuthMethod[] }>(
          'initialize',
          {
            protocolVersion: 1,
            clientInfo: getAcpClientInfo(),
            clientCapabilities: negotiateClientCapabilities(),
          },
          initTimeoutMs,
        );
      // info [acp-timing] 临时插桩：initialize 计时（含失败重试）
      const tInitialize = acpTimingStart(`initialize(${input.cliId}) timeout=${initTimeoutMs}`);
      try {
        const result = await attempt();
        tInitialize();
        return result;
      } catch {
        acpTimingLog('initialize:retry');
        const result = await attempt();
        tInitialize();
        return result;
      }
    },
    // info 认证：按 auth_methods 的 id 调用 session/authenticate
    authenticate: async (methodId: string) => {
      await request<unknown>('authenticate', { methodId }, input.handshakeTimeoutMs);
    },
    // info 分叉会话：session/fork 派生新 sid
    forkSession: async (sessionId: string, cwd: string) => {
      const result = await request<{ sessionId?: string }>(
        'session/fork',
        { sessionId, cwd, mcpServers: input.mcpServers ?? [] },
        input.handshakeTimeoutMs,
      );
      return { acpSessionId: String(result.sessionId ?? '') };
    },
    // info 会话列举
    listSessions: async () => request<unknown>('session/list', {}, input.handshakeTimeoutMs),
    // info 关闭会话
    closeSession: async (sessionId: string) => {
      await request<unknown>('session/close', { sessionId }, input.handshakeTimeoutMs);
    },
    // info 扩展请求（透传 method/params）
    extRequest: async (method: string, params: unknown) =>
      request<unknown>(method, params, input.handshakeTimeoutMs),
    // info 新会话（meta resume 复用本方法，resumeMeta 经 _meta 传递）
    newSession: async (cwd, resumeMeta) => {
      const params: Record<string, unknown> = {
        cwd,
        mcpServers: input.mcpServers ?? [],
        ...(resumeMeta !== undefined ? { _meta: resumeMeta } : {}),
      };
      // info [acp-timing] 临时插桩：session/new 计时
      const tNewSession = acpTimingStart('session/new');
      const result = await request<unknown>('session/new', params, input.handshakeTimeoutMs);
      tNewSession();
      const init = foldSessionInit(result);
      currentSessionId = init.acpSessionId;
      return init;
    },
    // info 恢复会话：meta 走 newSession+resumeMeta（forkSession 必须——claude CLI 约束 --session-id 与 resume 组合时必须 fork）；load 走 session/load（保持 sid）
    loadSession: async (sessionId, cwd, mode) => {
      if (mode === 'meta') {
        const init = await request<unknown>(
          'session/new',
          {
            cwd,
            mcpServers: input.mcpServers ?? [],
            _meta: { claudeCode: { options: { resume: true, forkSession: true, sessionId } } },
          },
          input.handshakeTimeoutMs,
        );
        const folded = foldSessionInit(init);
        currentSessionId = folded.acpSessionId;
        return folded;
      }
      // info [acp-timing] 临时插桩：session/load 计时
      const tLoadSession = acpTimingStart('session/load');
      await request<unknown>(
        'session/load',
        { sessionId, cwd, mcpServers: input.mcpServers ?? [] },
        input.handshakeTimeoutMs,
      );
      tLoadSession();
      currentSessionId = sessionId;
      return null;
    },
    // info 发起回合：stdin 串行硬约束（并发直接拒绝，队列归 service 层）
    sendPrompt: async (threadId, blocks) => {
      if (inFlightPrompt) {
        throw new Error('connection already has an in-flight prompt');
      }
      inFlightPrompt = true;
      // info [acp-timing] 临时插桩：记录回合发送时刻（首个 update 到达时换算首字延迟）
      promptTurnStartedAt = Date.now();
      promptTurnFirstUpdateLogged = false;
      const id = nextId;
      nextId += 1;
      const payload = stringifyJsonLine({ jsonrpc: '2.0', id, method: 'session/prompt', params: { sessionId: currentSessionId, prompt: blocks } }) + '\n';
      return new Promise<{ stopReason: string }>((resolve, reject) => {
        // info 单回合超时兜底（缺省不启用；启用时超时即收敛并释放串行标记）
        let timeoutTimer: NodeJS.Timeout | null = null;
        const promptTimeoutMs = input.promptTimeoutMs ?? 0;
        if (promptTimeoutMs > 0) {
          timeoutTimer = setTimeout(() => {
            pendingPrompts.delete(id);
            inFlightPrompt = false;
            if (promptTurnStartedAt > 0) {
              promptTurnStartedAt = 0;
            }
            reject(new Error(`session/prompt timeout after ${promptTimeoutMs}ms`));
          }, promptTimeoutMs);
          timeoutTimer.unref?.();
        }
        // info 清理超时计时器
        const clearTimeoutTimer = (): void => {
          if (timeoutTimer) {
            clearTimeout(timeoutTimer);
            timeoutTimer = null;
          }
        };
        pendingPrompts.set(id, {
          // info [acp-timing] 临时插桩：回合结束耗时
          resolve: (value) => {
            clearTimeoutTimer();
            if (promptTurnStartedAt > 0) {
              acpTimingLog('prompt:turn-done', `+${Date.now() - promptTurnStartedAt}ms`);
              promptTurnStartedAt = 0;
            }
            resolve(value);
          },
          reject: (e) => {
            clearTimeoutTimer();
            if (promptTurnStartedAt > 0) {
              acpTimingLog('prompt:turn-error', `+${Date.now() - promptTurnStartedAt}ms`);
              promptTurnStartedAt = 0;
            }
            reject(e);
          },
        });
        try {
          // info stdin 排水写失败（流不可用/积压越界）：立即释放串行标记并收敛
          if (!stdinWriter.write(payload)) {
            pendingPrompts.delete(id);
            clearTimeoutTimer();
            inFlightPrompt = false;
            reject(new Error('session/prompt stdin write failed'));
          }
        } catch (error) {
          // info stdin 写入失败（EPIPE）：立即释放串行标记并收敛
          pendingPrompts.delete(id);
          clearTimeoutTimer();
          inFlightPrompt = false;
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      });
    },
    // info 中断当前回合
    cancel: () => {
      notify('session/cancel', { sessionId: currentSessionId });
    },
    // info 配置项切换（T29 实测回填：claude adapter session/set_config_option {sessionId, configId, value}）
    setConfigOption: async (configId, value) => {
      // info [acp-timing] 临时插桩：set_config_option 计时
      const tSetConfig = acpTimingStart(`set_config_option(${configId})`);
      await request<unknown>('session/set_config_option', { sessionId: currentSessionId, configId, value }, input.handshakeTimeoutMs);
      tSetConfig();
    },
    // info 强杀进程树（kill 后在途 Promise 一律收敛，防 kill 未回 exit 时永久挂起）
    kill: async () => {
      updateBatcher.flush();
      await handle.kill();
      rejectPending(new Error('CLI connection killed'));
      // info kill 未回 exit（5s 超时兜底）时也通知上层收敛，防状态机滞留 active
      notifyExit(null);
    },
    // info 进程句柄
    handle,
    // info 可写事件回调初始 null（回退构造期 events，service 接线后覆盖）
    onUpdate: null,
    onPermissionRequest: null,
    onElicitationRequest: null,
    onExit: null,
    onStderr: null,
  };
  self = conn;
  return conn;
}
