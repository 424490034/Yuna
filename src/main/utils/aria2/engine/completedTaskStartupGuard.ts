import { readFile, unlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { argument, readRunIntent } from './runIntent';

export { parseSessionRunIntent } from './runIntent';

/** 启动恢复结果 */
export interface PreparedEngineStartup {
  /** 应用启动参数 */
  args: string[];
  /** RPC 就绪后的恢复动作 */
  reconcile: (isStopping: () => boolean) => Promise<void>;
}

/** 启动守卫 RPC 能力 */
export interface StartupGuardRpc {
  /** 查询任务状态，不存在时返回 null */
  tellStatus: (gid: string) => Promise<string | null>;
  /** 强制移除任务 */
  forceRemove: (gid: string) => Promise<void>;
  /** 恢复暂停任务 */
  unpause: (gid: string) => Promise<void>;
  /** 修改全局选项 */
  changeGlobalOption: (options: Record<string, string>) => Promise<void>;
}

/** 启动守卫依赖 */
export interface CompletedTaskStartupGuardDeps {
  /** 已完成任务 GID */
  completedGids: () => ReadonlySet<string>;
  /** 引擎 RPC */
  rpc: StartupGuardRpc;
  /** 移除任务结果 */
  removeResult: (gid: string) => Promise<void>;
  /** 是否恢复启动前运行中的任务 */
  resumeOnStartup?: () => boolean;
}

/** 恢复日志结构 */
interface RecoveryJournal {
  version: 1;
  source: string;
  resume: string[];
}

/**
 * 已完成任务启动守卫
 * 通过短暂暂停启动避免已完成任务被重新恢复或重复完成
 */
export class CompletedTaskStartupGuard {
  constructor(private readonly deps: CompletedTaskStartupGuardDeps) {}

  /**
   * 准备启动参数与恢复动作
   * @param args 原始启动参数
   * @returns 恢复计划，无需恢复时返回 null
   */
  async prepare(
    args: readonly string[],
  ): Promise<PreparedEngineStartup | null> {
    const sessionPath = argument(args, 'save-session');
    if (!sessionPath) {
      return null;
    }
    const sqlite = argument(args, 'enable-sqlite3-persistence') === 'true';
    const sourcePath = sqlite
      ? argument(args, 'sqlite3-db-path')
      : argument(args, 'input-file');
    if (!sourcePath) {
      return null;
    }

    const source = resolve(sourcePath);
    const journalPath = `${sessionPath}.completed-recovery.json`;
    let previous: RecoveryJournal | null = null;
    try {
      previous = JSON.parse(
        await readFile(journalPath, 'utf8'),
      ) as RecoveryJournal;
      if (previous.version !== 1 || previous.source !== source) {
        throw new Error('已完成任务恢复日志不属于当前会话');
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw error;
      }
    }

    const completed = this.deps.completedGids();
    if (!previous && completed.size === 0) {
      return null;
    }
    const intent = await readRunIntent(source, sqlite);
    const targets = [...intent.keys()].filter((gid) => completed.has(gid));
    const resumeOnStartup = this.deps.resumeOnStartup?.() ?? false;
    const resume = (
      previous
        ? previous.resume.filter((gid) => intent.has(gid))
        : [...intent.entries()]
            .filter(([, run]) => run)
            .map(([gid]) => gid)
    ).filter((gid) => resumeOnStartup && !completed.has(gid));
    if (!previous && targets.length === 0 && !resumeOnStartup) {
      return null;
    }

    await writeFile(
      journalPath,
      JSON.stringify({ version: 1, source, resume }),
      { encoding: 'utf8', mode: 0o600 },
    );

    return {
      args: [
        ...args.filter((value) => !value.startsWith('--pause=')),
        '--pause=true',
      ],
      reconcile: async (isStopping) => {
        for (const gid of targets) {
          if (isStopping()) {
            return;
          }
          const status = await this.deps.rpc.tellStatus(gid);
          if (status && !['complete', 'error', 'removed'].includes(status)) {
            await this.deps.rpc.forceRemove(gid);
          }
          await this.deps.removeResult(gid);
        }
        if (isStopping()) {
          return;
        }
        await this.deps.rpc.changeGlobalOption({ pause: 'false' });
        if (resumeOnStartup) {
          for (const gid of resume) {
            if (isStopping() || this.deps.completedGids().has(gid)) {
              continue;
            }
            const status = await this.deps.rpc.tellStatus(gid);
            if (status === 'paused') {
              await this.deps.rpc.unpause(gid);
            }
          }
        }
        if (!isStopping()) {
          await unlink(journalPath);
        }
      },
    };
  }
}
