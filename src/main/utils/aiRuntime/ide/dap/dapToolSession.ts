/**
 * 调试工具动作（完整 DAP 动作集）
 *
 * 口径：
 * - 动作与参考运行时保持一致：启动/附加、断点族、执行控制、状态读取、内存与自定义请求；
 * - 只读动作不触发审批，执行类动作由上层审批门拦截；
 * - 结果统一格式化为可读文本，超长截断；
 * - 结果整包为结构化信封：text 为模型可读文本，details 供渲染层分组渲染。
 */

import path from 'node:path';
import { dapSessionManager, type DapProcessApproval } from './dapSessionManager';
import {
  buildDapToolErrorResult,
  buildDapToolResult,
  buildDapToolSnapshot,
  type DapToolDetails,
  type DapToolSessionSnapshot,
} from './dapToolDetails';
import type { UrlToolTier } from '../chat/ideUrlRouterTypes';

/** 只读动作（不修改进程状态、不执行程序） */
export const DEBUG_READONLY_ACTIONS: ReadonlySet<string> = new Set([
  'output',
  'threads',
  'stack_trace',
  'scopes',
  'variables',
  'disassemble',
  'read_memory',
  'loaded_sources',
  'modules',
  'sessions',
]);

/**
 * 解析 debug 设备写审批档位（xd:// 设备档位管线消费的同步决策）。
 * 只读 action 免审（read）；执行类 action 与非法/缺省 action 一律 fail-closed 到 exec。
 * @param args 设备写 payload 解析后的参数
 * @returns 审批档位
 */
export function resolveDebugDeviceApprovalTier(args: Record<string, unknown>): UrlToolTier {
  // info action 统一小写后比对（大小写不敏感，缺省/非字符串按执行类处理）
  const raw = args.action;
  const action = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return action !== '' && DEBUG_READONLY_ACTIONS.has(action) ? 'read' : 'exec';
}

/** 动作输入 */
export interface DapToolActionInput {
  /** 会话线程 */
  threadId: string;
  /** 工作区根 */
  workspaceRoot: string;
  /** 动作 */
  action: string;
  /** 程序路径 */
  program?: string;
  /** 程序参数 */
  args?: string[];
  /** 适配器 */
  adapter?: string;
  /** 工作目录 */
  cwd?: string;
  /** 源文件 */
  file?: string;
  /** 行号 */
  line?: number;
  /** 函数名 */
  functionName?: string;
  /** 变量名 / 数据名 */
  name?: string;
  /** 条件 */
  condition?: string;
  /** 命中条件 */
  hitCondition?: string;
  /** 表达式 */
  expression?: string;
  /** 求值上下文 */
  context?: string;
  /** 帧 id */
  frameId?: number;
  /** 作用域引用 */
  scopeId?: number;
  /** 变量引用 */
  variableRef?: number;
  /** attach 进程号 */
  pid?: number;
  /** attach 端口 */
  port?: number;
  /** attach 主机 */
  host?: string;
  /** 栈帧上限 */
  levels?: number;
  /** 内存引用 */
  memoryReference?: string;
  /** 指令引用 */
  instructionReference?: string;
  /** 读取字节数 */
  count?: number;
  /** base64 写入载荷 */
  data?: string;
  /** 数据断点 id */
  dataId?: string;
  /** 访问类型 */
  accessType?: string;
  /** 自定义命令 */
  command?: string;
  /** 自定义参数 */
  arguments?: Record<string, unknown>;
  /** 偏移 */
  offset?: number;
  /** 指令条数 */
  instructionCount?: number;
  /** 指令偏移 */
  instructionOffset?: number;
  /** 解析符号 */
  resolveSymbols?: boolean;
  /** 允许部分结果 */
  allowPartial?: boolean;
  /** 模块起点 */
  startModule?: number;
  /** 模块数量 */
  moduleCount?: number;
  /** 等待超时（秒） */
  timeoutSec?: number;
  /** 调用方已完成用户审批（聊天工具门禁通过后置 true） */
  processApproved?: boolean;
  /** 反向请求审批回调（runInTerminal/startDebugging） */
  approveReverseRequest?: DapProcessApproval;
}

/** 结果截断上限 */
const RESULT_MAX_CHARS = 12_000;

/** 格式化结果 */
function format(value: unknown): string {
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  return text.length > RESULT_MAX_CHARS ? `${text.slice(0, RESULT_MAX_CHARS)}\n…（已截断）` : text;
}

/** 解析工作区内路径 */
function resolveInsideWorkspace(workspaceRoot: string, input: string): string {
  const normalized = input.replace(/\\/g, '/');
  const absolute = path.isAbsolute(normalized)
    ? path.normalize(normalized)
    : path.resolve(workspaceRoot, normalized);
  const relative = path.relative(workspaceRoot, absolute);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error('路径必须在工作区内。');
  }
  return absolute;
}

/** 组装结构化工具结果（text 逐字保留 + details 结构化） */
function done(input: {
  /** 调试 action 名 */
  action: string;
  /** 模型可读纯文本 */
  text: string;
  /** 结构化 details（action/success 之外的可选字段） */
  details?: Omit<DapToolDetails, 'action' | 'success'>;
}): string {
  return buildDapToolResult(input.text, {
    action: input.action,
    success: true,
    ...input.details,
  });
}

/** 读取当前会话快照（无会话返回 undefined） */
function currentSnapshot(threadId: string): DapToolSessionSnapshot | undefined {
  const summary = dapSessionManager.getActiveSession(threadId);
  return summary ? buildDapToolSnapshot(summary) : undefined;
}

/** 从响应体读取数组字段（非数组返回 undefined） */
function bodyArray(
  body: Record<string, unknown> | undefined,
  key: string,
): unknown[] | undefined {
  const value = body?.[key];
  return Array.isArray(value) ? value : undefined;
}

/** 从响应体读取字符串字段（非字符串返回 undefined） */
function bodyString(
  body: Record<string, unknown> | undefined,
  key: string,
): string | undefined {
  const value = body?.[key];
  return typeof value === 'string' ? value : undefined;
}

/** 从响应体读取数值字段（非有限数值返回 undefined） */
function bodyNumber(
  body: Record<string, unknown> | undefined,
  key: string,
): number | undefined {
  const value = body?.[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/**
 * 执行调试动作
 *
 * @param input 动作输入
 * @returns 结构化 JSON 结果（text 为模型可读文本，details 为渲染层结构化载荷）
 */
export async function runDapToolAction(input: DapToolActionInput): Promise<string> {
  const timeoutMs = input.timeoutSec ? input.timeoutSec * 1000 : undefined;
  // info 每次工具调用刷新反向请求审批回调，避免沿用上一轮已中止的交互上下文
  if (input.approveReverseRequest) {
    dapSessionManager.setReverseApproval(input.threadId, input.approveReverseRequest);
  }
  try {
    switch (input.action) {
      case 'launch': {
        if (!input.program) {
          return buildDapToolErrorResult(input.action, 'error: launch 需要 program 参数。');
        }
        const program = resolveInsideWorkspace(input.workspaceRoot, input.program);
        const cwd = input.cwd
          ? resolveInsideWorkspace(input.workspaceRoot, input.cwd)
          : input.workspaceRoot;
        // info 调用方聊天门禁已确认，进程边界携带审批标记
        const summary = await dapSessionManager.launch({
          threadId: input.threadId,
          program,
          cwd,
          ...(input.adapter ? { adapter: input.adapter } : {}),
          ...(input.args ? { args: input.args } : {}),
          ...(timeoutMs ? { timeoutMs } : {}),
          processApproved: input.processApproved === true,
          ...(input.approveReverseRequest
            ? { approveReverseRequest: input.approveReverseRequest }
            : {}),
        });
        return done({
          action: input.action,
          text: format(summary),
          details: { snapshot: buildDapToolSnapshot(summary) },
        });
      }
      case 'attach': {
        const summary = await dapSessionManager.attach({
          threadId: input.threadId,
          cwd: input.workspaceRoot,
          ...(input.adapter ? { adapter: input.adapter } : {}),
          ...(input.host ? { host: input.host } : {}),
          ...(input.port ? { port: input.port } : {}),
          ...(input.pid ? { pid: input.pid } : {}),
          ...(timeoutMs ? { timeoutMs } : {}),
          processApproved: input.processApproved === true,
          ...(input.approveReverseRequest
            ? { approveReverseRequest: input.approveReverseRequest }
            : {}),
        });
        return done({
          action: input.action,
          text: format(summary),
          details: { snapshot: buildDapToolSnapshot(summary) },
        });
      }
      case 'set_breakpoint': {
        if (input.functionName) {
          const body = await dapSessionManager.setFunctionBreakpoint(
            input.functionName,
            input.condition,
            input.threadId,
          );
          const list = bodyArray(body, 'breakpoints');
          return done({
            action: input.action,
            text: format(body),
            details: {
              ...(list ? { functionBreakpoints: list } : {}),
              snapshot: currentSnapshot(input.threadId),
            },
          });
        }
        if (!input.file || !input.line) {
          return buildDapToolErrorResult(input.action, 'error: set_breakpoint 需要 file+line 或 function。');
        }
        const body = await dapSessionManager.setBreakpoint(
          input.file,
          input.line,
          input.condition,
          input.hitCondition,
          input.threadId,
        );
        const list = bodyArray(body, 'breakpoints');
        return done({
          action: input.action,
          text: format(body ?? { ok: true }),
          details: {
            ...(list
              ? {
                  breakpoints: list.map((entry) => ({
                    ...(entry && typeof entry === 'object' ? entry : {}),
                    file: input.file,
                    line: input.line,
                  })),
                }
              : {}),
            snapshot: currentSnapshot(input.threadId),
          },
        });
      }
      case 'remove_breakpoint': {
        if (input.functionName) {
          const body = await dapSessionManager.removeFunctionBreakpoint(
            input.functionName,
            input.threadId,
          );
          return done({
            action: input.action,
            text: format(body),
            details: { snapshot: currentSnapshot(input.threadId) },
          });
        }
        if (!input.file || !input.line) {
          return buildDapToolErrorResult(input.action, 'error: remove_breakpoint 需要 file+line 或 function。');
        }
        await dapSessionManager.removeBreakpoint(input.file, input.line, input.threadId);
        return done({
          action: input.action,
          text: '断点已移除。',
          details: { snapshot: currentSnapshot(input.threadId) },
        });
      }
      case 'set_instruction_breakpoint': {
        if (!input.instructionReference) {
          return buildDapToolErrorResult(
            input.action,
            'error: set_instruction_breakpoint 需要 instruction_reference。',
          );
        }
        const body = await dapSessionManager.setInstructionBreakpoint(
          input.instructionReference,
          input.offset ?? 0,
          input.condition,
          input.hitCondition,
          input.threadId,
        );
        const list = bodyArray(body, 'breakpoints');
        return done({
          action: input.action,
          text: format(body),
          details: {
            ...(list ? { instructionBreakpoints: list } : {}),
            snapshot: currentSnapshot(input.threadId),
          },
        });
      }
      case 'remove_instruction_breakpoint': {
        if (!input.instructionReference) {
          return buildDapToolErrorResult(
            input.action,
            'error: remove_instruction_breakpoint 需要 instruction_reference。',
          );
        }
        const body = await dapSessionManager.removeInstructionBreakpoint(
          input.instructionReference,
          input.offset ?? 0,
          input.threadId,
        );
        return done({
          action: input.action,
          text: format(body),
          details: { snapshot: currentSnapshot(input.threadId) },
        });
      }
      case 'data_breakpoint_info': {
        if (!input.name) {
          return buildDapToolErrorResult(input.action, 'error: data_breakpoint_info 需要 name。');
        }
        const body = await dapSessionManager.dataBreakpointInfo(
          input.name,
          input.frameId,
          input.threadId,
        );
        return done({
          action: input.action,
          text: format(body),
          details: {
            ...(body ? { dataBreakpointInfo: body } : {}),
            snapshot: currentSnapshot(input.threadId),
          },
        });
      }
      case 'set_data_breakpoint': {
        if (!input.dataId || !input.accessType) {
          return buildDapToolErrorResult(
            input.action,
            'error: set_data_breakpoint 需要 data_id 与 access_type。',
          );
        }
        const body = await dapSessionManager.setDataBreakpoint(
          input.dataId,
          input.accessType,
          input.condition,
          input.hitCondition,
          input.threadId,
        );
        const list = bodyArray(body, 'breakpoints');
        return done({
          action: input.action,
          text: format(body),
          details: {
            ...(list ? { dataBreakpoints: list } : {}),
            snapshot: currentSnapshot(input.threadId),
          },
        });
      }
      case 'remove_data_breakpoint': {
        if (!input.dataId) {
          return buildDapToolErrorResult(input.action, 'error: remove_data_breakpoint 需要 data_id。');
        }
        const body = await dapSessionManager.removeDataBreakpoint(input.dataId, input.threadId);
        return done({
          action: input.action,
          text: format(body),
          details: { snapshot: currentSnapshot(input.threadId) },
        });
      }
      case 'continue':
      case 'step_over':
      case 'step_in':
      case 'step_out': {
        const outcome =
          input.action === 'continue'
            ? await dapSessionManager.continue(input.threadId, timeoutMs ?? 30_000)
            : input.action === 'step_over'
              ? await dapSessionManager.stepOver(input.threadId, timeoutMs ?? 30_000)
              : input.action === 'step_in'
                ? await dapSessionManager.stepIn(input.threadId, timeoutMs ?? 30_000)
                : await dapSessionManager.stepOut(input.threadId, timeoutMs ?? 30_000);
        return done({
          action: input.action,
          text: format(outcome),
          details: {
            state: outcome.state,
            timedOut: outcome.timedOut,
            snapshot: currentSnapshot(input.threadId),
          },
        });
      }
      case 'pause': {
        const summary = await dapSessionManager.pause(input.threadId);
        return done({
          action: input.action,
          text: format(summary),
          details: { snapshot: buildDapToolSnapshot(summary) },
        });
      }
      case 'evaluate': {
        if (!input.expression) {
          return buildDapToolErrorResult(input.action, 'error: evaluate 需要 expression。');
        }
        const body = await dapSessionManager.evaluate(
          input.expression,
          input.frameId,
          input.context ?? 'repl',
          input.threadId,
        );
        return done({
          action: input.action,
          text: format(body),
          details: {
            evaluation: { expression: input.expression, ...(body ?? {}) },
            snapshot: currentSnapshot(input.threadId),
          },
        });
      }
      case 'threads': {
        const body = await dapSessionManager.threads(input.threadId);
        return done({
          action: input.action,
          text: format(body),
          details: {
            threads: bodyArray(body, 'threads') ?? [],
            snapshot: currentSnapshot(input.threadId),
          },
        });
      }
      case 'stack_trace': {
        const body = await dapSessionManager.stackTrace(
          1,
          0,
          input.levels ?? 20,
          input.threadId,
        );
        return done({
          action: input.action,
          text: format(body),
          details: {
            stackFrames: bodyArray(body, 'stackFrames') ?? [],
            snapshot: currentSnapshot(input.threadId),
          },
        });
      }
      case 'scopes': {
        const summary = dapSessionManager.getActiveSession(input.threadId);
        const frameId = input.frameId ?? summary?.frameId;
        if (frameId === undefined) {
          return buildDapToolErrorResult(input.action, 'error: scopes 需要 frame_id（当前无停止帧）。');
        }
        const body = await dapSessionManager.scopes(frameId, input.threadId);
        return done({
          action: input.action,
          text: format(body),
          details: {
            scopes: bodyArray(body, 'scopes') ?? [],
            snapshot: currentSnapshot(input.threadId),
          },
        });
      }
      case 'variables': {
        const ref = input.variableRef ?? input.scopeId;
        if (ref === undefined) {
          return buildDapToolErrorResult(input.action, 'error: variables 需要 variable_ref 或 scope_id。');
        }
        const body = await dapSessionManager.variables(ref, input.threadId);
        return done({
          action: input.action,
          text: format(body),
          details: {
            variables: bodyArray(body, 'variables') ?? [],
            snapshot: currentSnapshot(input.threadId),
          },
        });
      }
      case 'disassemble': {
        const summary = dapSessionManager.getActiveSession(input.threadId);
        const reference = input.memoryReference ?? summary?.instructionPointerReference;
        if (!reference) {
          return buildDapToolErrorResult(
            input.action,
            'error: disassemble 需要 memory_reference（当前无指令指针）。',
          );
        }
        const body = await dapSessionManager.disassemble(
          reference,
          input.instructionOffset ?? input.offset ?? 0,
          input.instructionCount ?? input.count ?? 40,
          input.threadId,
          {
            ...(input.resolveSymbols !== undefined
              ? { resolveSymbols: input.resolveSymbols }
              : {}),
            ...(input.allowPartial !== undefined
              ? { allowPartial: input.allowPartial }
              : {}),
          },
        );
        return done({
          action: input.action,
          text: format(body),
          details: {
            disassembly: bodyArray(body, 'instructions') ?? [],
            snapshot: currentSnapshot(input.threadId),
          },
        });
      }
      case 'read_memory': {
        if (!input.memoryReference) {
          return buildDapToolErrorResult(input.action, 'error: read_memory 需要 memory_reference。');
        }
        const body = await dapSessionManager.readMemory(
          input.memoryReference,
          input.count ?? 64,
          input.threadId,
        );
        const unreadable = bodyNumber(body, 'unreadableBytes');
        return done({
          action: input.action,
          text: format(body),
          details: {
            memoryAddress: bodyString(body, 'address') ?? input.memoryReference,
            ...(bodyString(body, 'data') !== undefined ? { memoryData: bodyString(body, 'data') } : {}),
            ...(unreadable !== undefined ? { unreadableBytes: unreadable } : {}),
            snapshot: currentSnapshot(input.threadId),
          },
        });
      }
      case 'write_memory': {
        if (!input.memoryReference || !input.data) {
          return buildDapToolErrorResult(
            input.action,
            'error: write_memory 需要 memory_reference 与 data。',
          );
        }
        const body = await dapSessionManager.writeMemory(
          input.memoryReference,
          input.data,
          input.offset ?? 0,
          input.threadId,
        );
        const written = bodyNumber(body, 'bytesWritten');
        return done({
          action: input.action,
          text: format(body),
          details: {
            memoryAddress: bodyString(body, 'address') ?? input.memoryReference,
            ...(written !== undefined ? { bytesWritten: written } : {}),
            snapshot: currentSnapshot(input.threadId),
          },
        });
      }
      case 'modules': {
        const body = await dapSessionManager.modules(
          input.startModule ?? 0,
          input.moduleCount ?? 100,
          input.threadId,
        );
        return done({
          action: input.action,
          text: format(body),
          details: {
            modules: bodyArray(body, 'modules') ?? [],
            snapshot: currentSnapshot(input.threadId),
          },
        });
      }
      case 'loaded_sources': {
        const body = await dapSessionManager.loadedSources(input.threadId);
        return done({
          action: input.action,
          text: format(body),
          details: {
            sources: bodyArray(body, 'sources') ?? [],
            snapshot: currentSnapshot(input.threadId),
          },
        });
      }
      case 'custom_request': {
        if (!input.command) {
          return buildDapToolErrorResult(input.action, 'error: custom_request 需要 command。');
        }
        const body = await dapSessionManager.customRequest(
          input.command,
          input.arguments,
          input.threadId,
        );
        return done({
          action: input.action,
          text: format(body),
          details: {
            customBody: body ?? null,
            snapshot: currentSnapshot(input.threadId),
          },
        });
      }
      case 'output': {
        const output = dapSessionManager.getOutput(input.threadId);
        if (!output.text) {
          return done({ action: input.action, text: '（无输出）', details: { output: '' } });
        }
        const text = output.truncated ? `${output.text}\n…（输出已截断）` : output.text;
        return done({ action: input.action, text, details: { output: output.text } });
      }
      case 'sessions': {
        const list = dapSessionManager.listSessions();
        return done({
          action: input.action,
          text: format(list),
          details: { sessions: list, snapshot: currentSnapshot(input.threadId) },
        });
      }
      case 'terminate': {
        await dapSessionManager.terminate(input.threadId);
        return done({ action: input.action, text: '调试会话已终止。' });
      }
      default:
        return buildDapToolErrorResult(input.action, `error: 未知动作 ${input.action}`);
    }
  } catch (error) {
    return buildDapToolErrorResult(
      input.action,
      `error: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/** 清理线程调试会话 */
export function disposeDapSession(threadId: string): void {
  dapSessionManager.disposeThread(threadId);
}
