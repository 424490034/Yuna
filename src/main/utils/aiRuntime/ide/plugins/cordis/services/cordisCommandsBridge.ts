/**
 * cordisCommandsBridge — 官方 CommandRuntime 与宿主斜杠分发面的桥。
 *
 * 分发序：官方 commands 服务存在（bundle 行已挂载）时优先官方 execute——
 * 官方按 scope 分层遮蔽（根面 global 层 / preset 子行 scope 层），同一命令名
 * 在 preset 内以 preset 层定义为准；官方未解析（语法/名称不命中）回落自建
 * 适配器（旧直挂路径仍由自建 commands 服务承载）。
 *
 * agent 契约：官方 execute/list/find 以 agent 为 scope 链源；宿主会话门面经
 * createScope 升级为 scope carrier（dshSessionCompat），session.append 满足
 * 官方 command/run、command/done 生命周期事件的记录契约。
 */
import { aiLogger } from '../../../../../logger';
import { getRootCtx } from '../cordisRuntime';
import { getDshAgentFacade } from './dshSessionCompat';
import {
  executeCordisCommand,
  findCordisCommand,
  type CordisCommandRunResult,
} from './cordisCommandsAdapter';

/** 官方 CommandRuntime 最小面（宿主只消费 find/execute；register 由桥包装层投影） */
interface OfficialCommandsServiceLike {
  /** 解析一个有效命令定义（官方 scope 遮蔽语义） */
  find: (agent: unknown, name: string) => unknown;
  /** 解析并执行命令（记录 command/run、command/done 生命周期） */
  execute: (
    agent: unknown,
    line: string,
    attachments: readonly unknown[],
    signal: AbortSignal,
  ) => Promise<unknown>;
}

/** 官方执行结果的命令载荷面 */
interface OfficialCommandExecutionLike {
  /** 执行结果 */
  result?: {
    /** 结果种类（success/error） */
    kind?: unknown;
    /** 结果正文 */
    text?: unknown;
  };
}

/**
 * 读取官方 commands 服务（运行时未启动或官方行未挂载时 undefined）
 *
 * @returns 官方 CommandRuntime；不可用时 undefined
 */
function readOfficialCommands(): OfficialCommandsServiceLike | undefined {
  const ctx = getRootCtx();
  if (!ctx) {
    return undefined;
  }
  try {
    const service = (ctx as unknown as Record<string, unknown>)['commands'];
    if (
      service &&
      typeof (service as OfficialCommandsServiceLike).execute === 'function' &&
      typeof (service as OfficialCommandsServiceLike).find === 'function'
    ) {
      return service as OfficialCommandsServiceLike;
    }
  } catch {
    // info 服务未就绪（官方行尚未挂载）：走回落
  }
  return undefined;
}

/**
 * 判定斜杠命令是否可分发（官方 find 优先，回落自建表）
 *
 * @param threadId 会话线程 id（scope 链源）
 * @param slash 命令名（不带斜杠）
 * @returns 是否存在可执行定义
 */
export function findCordisCommandBridge(threadId: string, slash: string): boolean {
  const official = readOfficialCommands();
  if (official) {
    try {
      const facade = getDshAgentFacade(threadId);
      if (official.find(facade, slash) !== undefined) {
        return true;
      }
    } catch (error) {
      // info 门面未就绪（会话未创建）不阻断判定，回落自建表
      aiLogger.info(
        `[cordis] 官方命令判定回落（门面未就绪）: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  return findCordisCommand(slash) !== undefined;
}

/**
 * 执行斜杠命令（官方 execute 优先；官方未解析时回落自建适配器）
 *
 * @param threadId 会话线程 id（scope 链源与生命周期事件归属会话）
 * @param slash 命令名（不带斜杠）
 * @param args 参数串
 * @returns 执行结果；官方与自建均未解析时 undefined
 */
export async function executeCordisCommandBridge(
  threadId: string,
  slash: string,
  args: string,
): Promise<CordisCommandRunResult | undefined> {
  const official = readOfficialCommands();
  if (official) {
    try {
      const facade = getDshAgentFacade(threadId);
      // info 官方 parseCommand 以完整斜杠行解析（命令名后须为空白或行尾）
      const line = args ? `/${slash} ${args}` : `/${slash}`;
      const execution = (await official.execute(
        facade,
        line,
        [],
        new AbortController().signal,
      )) as OfficialCommandExecutionLike | undefined;
      if (execution?.result) {
        if (execution.result.kind === 'error') {
          return { body: typeof execution.result.text === 'string' ? execution.result.text : '命令执行失败' };
        }
        return { body: typeof execution.result.text === 'string' ? execution.result.text : undefined };
      }
      // info undefined = 官方语法/名称未解析：回落自建表
    } catch (error) {
      // info 官方已受理但执行失败（handler 抛错/中止）：命令存在，语义归官方，不回落
      const message = error instanceof Error ? error.message : String(error);
      return { body: `命令执行失败：${message}` };
    }
  }
  return executeCordisCommand({ slash, args });
}
