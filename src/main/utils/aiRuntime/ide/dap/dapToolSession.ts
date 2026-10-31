/**
 * 调试工具动作（完整 DAP 动作集）
 *
 * 口径：
 * - 动作与参考运行时保持一致：启动/附加、断点族、执行控制、状态读取、内存与自定义请求；
 * - 只读动作不触发审批，执行类动作由上层审批门拦截；
 * - 结果统一格式化为可读文本，超长截断。
 */

import path from 'node:path';
import { dapSessionManager, type DapProcessApproval } from './dapSessionManager';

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

/**
 * 执行调试动作
 *
 * @param input 动作输入
 * @returns 文本结果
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
          return 'error: launch 需要 program 参数。';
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
        return format(summary);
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
        return format(summary);
      }
      case 'set_breakpoint': {
        if (input.functionName) {
          return format(
            await dapSessionManager.setFunctionBreakpoint(
              input.functionName,
              input.condition,
              input.threadId,
            ),
          );
        }
        if (!input.file || !input.line) {
          return 'error: set_breakpoint 需要 file+line 或 function。';
        }
        const body = await dapSessionManager.setBreakpoint(
          input.file,
          input.line,
          input.condition,
          input.hitCondition,
          input.threadId,
        );
        return format(body ?? { ok: true });
      }
      case 'remove_breakpoint': {
        if (input.functionName) {
          return format(
            await dapSessionManager.removeFunctionBreakpoint(
              input.functionName,
              input.threadId,
            ),
          );
        }
        if (!input.file || !input.line) {
          return 'error: remove_breakpoint 需要 file+line 或 function。';
        }
        await dapSessionManager.removeBreakpoint(input.file, input.line, input.threadId);
        return '断点已移除。';
      }
      case 'set_instruction_breakpoint': {
        if (!input.instructionReference) {
          return 'error: set_instruction_breakpoint 需要 instruction_reference。';
        }
        return format(
          await dapSessionManager.setInstructionBreakpoint(
            input.instructionReference,
            input.offset ?? 0,
            input.condition,
            input.hitCondition,
            input.threadId,
          ),
        );
      }
      case 'remove_instruction_breakpoint': {
        if (!input.instructionReference) {
          return 'error: remove_instruction_breakpoint 需要 instruction_reference。';
        }
        return format(
          await dapSessionManager.removeInstructionBreakpoint(
            input.instructionReference,
            input.offset ?? 0,
            input.threadId,
          ),
        );
      }
      case 'data_breakpoint_info': {
        if (!input.name) {
          return 'error: data_breakpoint_info 需要 name。';
        }
        return format(
          await dapSessionManager.dataBreakpointInfo(input.name, input.frameId, input.threadId),
        );
      }
      case 'set_data_breakpoint': {
        if (!input.dataId || !input.accessType) {
          return 'error: set_data_breakpoint 需要 data_id 与 access_type。';
        }
        return format(
          await dapSessionManager.setDataBreakpoint(
            input.dataId,
            input.accessType,
            input.condition,
            input.hitCondition,
            input.threadId,
          ),
        );
      }
      case 'remove_data_breakpoint': {
        if (!input.dataId) {
          return 'error: remove_data_breakpoint 需要 data_id。';
        }
        return format(
          await dapSessionManager.removeDataBreakpoint(input.dataId, input.threadId),
        );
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
        return format(outcome);
      }
      case 'pause': {
        return format(await dapSessionManager.pause(input.threadId));
      }
      case 'evaluate': {
        if (!input.expression) {
          return 'error: evaluate 需要 expression。';
        }
        return format(
          await dapSessionManager.evaluate(
            input.expression,
            input.frameId,
            input.context ?? 'repl',
            input.threadId,
          ),
        );
      }
      case 'threads': {
        return format(await dapSessionManager.threads(input.threadId));
      }
      case 'stack_trace': {
        return format(
          await dapSessionManager.stackTrace(1, 0, input.levels ?? 20, input.threadId),
        );
      }
      case 'scopes': {
        const summary = dapSessionManager.getActiveSession(input.threadId);
        const frameId = input.frameId ?? summary?.frameId;
        if (frameId === undefined) {
          return 'error: scopes 需要 frame_id（当前无停止帧）。';
        }
        return format(await dapSessionManager.scopes(frameId, input.threadId));
      }
      case 'variables': {
        const ref = input.variableRef ?? input.scopeId;
        if (ref === undefined) {
          return 'error: variables 需要 variable_ref 或 scope_id。';
        }
        return format(await dapSessionManager.variables(ref, input.threadId));
      }
      case 'disassemble': {
        const summary = dapSessionManager.getActiveSession(input.threadId);
        const reference = input.memoryReference ?? summary?.instructionPointerReference;
        if (!reference) {
          return 'error: disassemble 需要 memory_reference（当前无指令指针）。';
        }
        return format(
          await dapSessionManager.disassemble(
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
          ),
        );
      }
      case 'read_memory': {
        if (!input.memoryReference) {
          return 'error: read_memory 需要 memory_reference。';
        }
        return format(
          await dapSessionManager.readMemory(
            input.memoryReference,
            input.count ?? 64,
            input.threadId,
          ),
        );
      }
      case 'write_memory': {
        if (!input.memoryReference || !input.data) {
          return 'error: write_memory 需要 memory_reference 与 data。';
        }
        return format(
          await dapSessionManager.writeMemory(
            input.memoryReference,
            input.data,
            input.offset ?? 0,
            input.threadId,
          ),
        );
      }
      case 'modules': {
        return format(
          await dapSessionManager.modules(
            input.startModule ?? 0,
            input.moduleCount ?? 100,
            input.threadId,
          ),
        );
      }
      case 'loaded_sources': {
        return format(await dapSessionManager.loadedSources(input.threadId));
      }
      case 'custom_request': {
        if (!input.command) {
          return 'error: custom_request 需要 command。';
        }
        return format(
          await dapSessionManager.customRequest(
            input.command,
            input.arguments,
            input.threadId,
          ),
        );
      }
      case 'output': {
        const output = dapSessionManager.getOutput(input.threadId);
        if (!output.text) {
          return '（无输出）';
        }
        return output.truncated ? `${output.text}\n…（输出已截断）` : output.text;
      }
      case 'sessions': {
        return format(dapSessionManager.listSessions());
      }
      case 'terminate': {
        await dapSessionManager.terminate(input.threadId);
        return '调试会话已终止。';
      }
      default:
        return `error: 未知动作 ${input.action}`;
    }
  } catch (error) {
    return `error: ${error instanceof Error ? error.message : String(error)}`;
  }
}

/** 清理线程调试会话 */
export function disposeDapSession(threadId: string): void {
  dapSessionManager.disposeThread(threadId);
}
