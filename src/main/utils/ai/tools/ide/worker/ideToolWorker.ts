// info IDE 常驻 Bun worker 入口：经 stdin/stdout JSONL RPC 驱动 IDE 上游工具
// info 由 scripts/bundle-IDE.mjs 打包到 resources/IDE/ide-tool-worker.js（bun build --target=bun）
// info 仅支持捆绑 Bun 执行（EditTool 读 Bun.env、bun:sqlite、import with type:text 均 Bun 专属）
// info 协议见 ../protocol.ts（与主进程共用类型与编解码）

import { toolWireSchema } from '@oh-my-pi/pi-ai';

import {
  BUILTIN_TOOLS,
  HIDDEN_TOOLS,
  Settings,
  VERSION,
  type IdeToolVendorTool,
  type IdeToolVendorToolSession,
} from '@oh-my-pi/pi-coding-agent';

import {
  encodeOmpFrame,
  isMainToWorkerFrame,
  isIdeToolName,
  IdeToolJsonlParser,
  type IdeToolCallFrame,
  type IdeToolMainToWorkerFrame,
  type IdeToolRpcErrorCode,
  type IdeToolName,
  type IdeToolWorkerToMainFrame,
} from '../protocol';

// info 会话 LRU 上限（主进程 dispose 显式清理，此为兜底防泄漏）
const MAX_SESSIONS = 32;

// info worker 会话条目：ToolSession + 工具实例缓存 + 活跃模型（分档挂点）
interface WorkerSession {
  session: IdeToolVendorToolSession;
  tools: Map<IdeToolName, IdeToolVendorTool>;
  activeModel?: string;
}

// info 会话表（Map 插入序即 LRU 序）
const sessions = new Map<string, WorkerSession>();

// info 进行中调用的中止控制器（cancel 帧透传）
const pending = new Map<number, AbortController>();

/** describe 会话桶：按活跃模型隔离（session 闭包捕获本桶模型，杜绝并发 describe 帧的全局竞态） */
const describeBuckets = new Map<
  string,
  { session: IdeToolVendorToolSession; tools: Map<IdeToolName, IdeToolVendorTool> }
>();

/** describe 桶 LRU 上限（模型数有限，防泄漏兜底） */
const MAX_DESCRIBE_BUCKETS = 8;

/** 取指定模型的 describe 会话桶（含工具实例缓存，跨帧复用 EditTool 等带管线的工厂产物） */
function getDescribeBucket(
  model: string | undefined,
): { session: IdeToolVendorToolSession; tools: Map<IdeToolName, IdeToolVendorTool> } {
  const key = model ?? '';
  const existing = describeBuckets.get(key);
  if (existing) {
    describeBuckets.delete(key);
    describeBuckets.set(key, existing);
    return existing;
  }
  const bucket: { session: IdeToolVendorToolSession; tools: Map<IdeToolName, IdeToolVendorTool> } = {
    session: {
      cwd: process.cwd(),
      hasUI: false,
      getSessionFile: () => null,
      getSessionSpawns: () => null,
      settings: Settings.isolated(),
      // info 闭包捕获本桶模型：IDE resolveEditMode/classifyModel 据此分档，与真实 agent 的 per-session 语义一致
      getActiveModelString: () => model,
    },
    tools: new Map(),
  };
  describeBuckets.set(key, bucket);
  while (describeBuckets.size > MAX_DESCRIBE_BUCKETS) {
    const oldestKey = describeBuckets.keys().next().value;
    if (oldestKey === undefined) break;
    describeBuckets.delete(oldestKey);
  }
  return bucket;
}

/** 向主进程写一帧（stdout 仅承载 JSONL，其余诊断一律走 stderr） */
function send(frame: IdeToolWorkerToMainFrame): void {
  process.stdout.write(encodeOmpFrame(frame));
}

/** 触碰会话（LRU 刷新 + 懒创建 + 超限淘汰最旧） */
function touchSession(sessionKey: string, cwd: string, model?: string): WorkerSession {
  const existing = sessions.get(sessionKey);
  if (existing) {
    sessions.delete(sessionKey);
    sessions.set(sessionKey, existing);
    if (model !== undefined) existing.activeModel = model;
    return existing;
  }
  // info 模型分档挂点：activeModel 由 call/describe 帧刷新，IDE 内部 classifyModel 据此自动分档
  const created: WorkerSession = {
    activeModel: model,
    tools: new Map(),
    session: {
      cwd,
      hasUI: false,
      getSessionFile: () => null,
      getSessionSpawns: () => null,
      settings: Settings.isolated(),
      getActiveModelString: () => created.activeModel,
    },
  };
  sessions.set(sessionKey, created);
  while (sessions.size > MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (oldestKey === undefined) break;
    sessions.delete(oldestKey);
  }
  return created;
}

/** 取会话内工具实例（工厂产物缓存；edit 的 mode/description 每次 getter 动态求值） */
async function getTool(entry: WorkerSession, toolName: IdeToolName): Promise<IdeToolVendorTool> {
  const cached = entry.tools.get(toolName);
  if (cached) return cached;
  // info 隐藏工具（think 等）不在 BUILTIN_TOOLS 中，回退 HIDDEN_TOOLS
  const factory = BUILTIN_TOOLS[toolName] ?? HIDDEN_TOOLS[toolName];
  if (typeof factory !== 'function') {
    throw new Error(`IDE 工具工厂缺失: ${toolName}`);
  }
  const tool = await factory(entry.session);
  if (!tool) {
    throw new Error(`IDE 工具工厂返回空: ${toolName}`);
  }
  entry.tools.set(toolName, tool);
  return tool;
}

/** 发送错误帧（统一收口） */
function sendError(id: number, code: IdeToolRpcErrorCode, message: string, recoverable: boolean): void {
  send({ type: 'error', id, code, message, recoverable });
}

/** 处理单工具调用：执行 + update 流式透传 + 结果/错误回帧 */
async function handleCall(frame: IdeToolCallFrame): Promise<void> {
  if (!isIdeToolName(frame.tool)) {
    sendError(frame.id, 'UNKNOWN_TOOL', `未知工具: ${String(frame.tool)}`, false);
    return;
  }
  const entry = touchSession(frame.sessionKey, frame.cwd, frame.model);
  const controller = new AbortController();
  pending.set(frame.id, controller);
  try {
    const tool = await getTool(entry, frame.tool);
    const result = await tool.execute(`yuan-${frame.id}`, frame.params, controller.signal, (partial) => {
      send({ type: 'update', id: frame.id, partial });
    });
    send({ type: 'ok', id: frame.id, result });
  } catch (error) {
    if (controller.signal.aborted) {
      // info 中止语义：CANCELLED 码让主进程上抛而非转为模型可见的 isError 结果
      sendError(frame.id, 'CANCELLED', '调用已中止', false);
      return;
    }
    // info 工具级抛错对模型即真实结果：TOOL_ERROR 不降级，主进程转为 isError 结果
    sendError(frame.id, 'TOOL_ERROR', error instanceof Error ? error.message : String(error), false);
  } finally {
    pending.delete(frame.id);
  }
}

/** 处理 describe：取工具动态描述与参数 schema（edit 按活跃模型分档产出对应变体） */
async function handleDescribe(id: number, model: string | undefined, toolName: IdeToolName): Promise<void> {
  if (!isIdeToolName(toolName)) {
    sendError(id, 'UNKNOWN_TOOL', `未知工具: ${String(toolName)}`, false);
    return;
  }
  try {
    // info 分桶取工具实例：edit 描述/参数为动态 getter，按本桶模型分档求值（并发帧互不污染）
    const bucket = getDescribeBucket(model);
    const tool = await getTool(bucket, toolName);
    // info parameters 是 ArkType 可调用校验器，须经 toolWireSchema 转 JSON Schema 才能过 JSONL
    send({
      type: 'ok',
      id,
      result: { description: tool.description, parameters: toolWireSchema(tool) },
    });
  } catch (error) {
    sendError(id, 'TOOL_ERROR', error instanceof Error ? error.message : String(error), false);
  }
}

/** 帧分发（异步处理器 fire-and-forget，异常兜底回 PROTOCOL 帧） */
function dispatch(frame: IdeToolMainToWorkerFrame): void {
  switch (frame.op) {
    case 'call':
      void handleCall(frame).catch((error: unknown) => {
        sendError(frame.id, 'PROTOCOL', `call 处理异常: ${String(error)}`, true);
      });
      break;
    case 'describe':
      void handleDescribe(frame.id, frame.model, frame.tool).catch((error: unknown) => {
        sendError(frame.id, 'PROTOCOL', `describe 处理异常: ${String(error)}`, true);
      });
      break;
    case 'dispose':
      sessions.delete(frame.sessionKey);
      send({ type: 'ok', id: frame.id, result: { disposed: frame.sessionKey } });
      break;
    case 'cancel':
      pending.get(frame.targetId)?.abort();
      break;
    case 'ping':
      send({ type: 'ok', id: frame.id, result: { pong: true, bunVersion: Bun.version } });
      break;
    default:
      break;
  }
}

/** 主循环：stdin 字节流 → 流式解码 → 逐帧分发 */
async function main(): Promise<void> {
  const decoder = new TextDecoder('utf-8');
  const parser = new IdeToolJsonlParser<IdeToolMainToWorkerFrame>((reason) => {
    process.stderr.write(`[ide-tool-worker][corrupt-frame] ${reason}\n`);
  });
  for await (const chunk of Bun.stdin.stream()) {
    const text = decoder.decode(chunk, { stream: true });
    for (const frame of parser.push(text)) {
      if (isMainToWorkerFrame(frame)) dispatch(frame);
      else process.stderr.write(`[ide-tool-worker][bad-frame] ${JSON.stringify(frame).slice(0, 200)}\n`);
    }
  }
}

// info 启动即发握手帧（版本 + 工具清单），主进程以此为就绪标记
send({ type: 'ready', ideToolVersion: VERSION, tools: Object.keys(BUILTIN_TOOLS) });
void main().catch((error: unknown) => {
  process.stderr.write(`[ide-tool-worker][fatal] ${String(error)}\n`);
  process.exit(1);
});
