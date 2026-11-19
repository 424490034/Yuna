/**
 * 任务工作区测试夹具
 *
 * 提供真实临时工作树与可观测的假工作树回调，模拟真实创建与清理行为。
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type {
  WorktreeFinalizeResult,
  WorktreePrepareResult,
} from '../../../worktree/gitWorktreeIsolation';
import type {
  OvnfsTaskWorktreeAdapter,
  OvnfsTaskWorktreeCleanupRequest,
  OvnfsTaskWorktreePrepareRequest,
} from '../../ovnfsTaskWorkspaceTypes';

/** 可观测的假工作树适配器 */
export interface FakeWorktreeAdapter extends OvnfsTaskWorktreeAdapter {
  /** 准备请求记录 */
  prepareRequests: OvnfsTaskWorktreePrepareRequest[];
  /** 清理请求记录 */
  cleanupRequests: OvnfsTaskWorktreeCleanupRequest[];
}

/** 假工作树适配器选项 */
export interface FakeWorktreeOptions {
  /** 工作树基础目录，缺省为系统临时目录 */
  baseDir?: string;
  /** 自定义准备实现 */
  prepare?: (request: OvnfsTaskWorktreePrepareRequest) => Promise<WorktreePrepareResult>;
  /** 自定义清理实现 */
  cleanup?: (request: OvnfsTaskWorktreeCleanupRequest) => Promise<WorktreeFinalizeResult>;
}

/**
 * 创建真实临时目录
 *
 * @param baseDir 基础目录
 * @param prefix 目录前缀
 * @returns 临时目录绝对路径
 */
export async function createTempDir(baseDir: string, prefix: string): Promise<string> {
  return fs.mkdtemp(path.join(baseDir, prefix));
}

/**
 * 创建假工作树适配器
 *
 * 缺省准备会在真实临时目录内写入种子文件，缺省清理会真实删除该目录。
 *
 * @param options 适配器选项
 * @returns 可观测的假适配器
 */
export function createFakeWorktreeAdapter(options: FakeWorktreeOptions = {}): FakeWorktreeAdapter {
  // 准备请求记录
  const prepareRequests: OvnfsTaskWorktreePrepareRequest[] = [];
  // 清理请求记录
  const cleanupRequests: OvnfsTaskWorktreeCleanupRequest[] = [];

  return {
    prepareRequests,
    cleanupRequests,

    /**
     * 准备真实临时工作树
     *
     * @param request 准备请求
     * @returns 工作树准备结果
     */
    async prepare(request: OvnfsTaskWorktreePrepareRequest): Promise<WorktreePrepareResult> {
      prepareRequests.push(request);
      if (options.prepare) return options.prepare(request);
      const dir = await createTempDir(options.baseDir ?? os.tmpdir(), `task-wt-${request.taskId}-`);
      await fs.writeFile(path.join(dir, 'seed.txt'), 'seed\n', 'utf8');
      return { ok: true, dir };
    },

    /**
     * 清理真实临时工作树
     *
     * @param request 清理请求
     * @returns 工作树清理结果
     */
    async cleanup(request: OvnfsTaskWorktreeCleanupRequest): Promise<WorktreeFinalizeResult> {
      cleanupRequests.push(request);
      if (options.cleanup) return options.cleanup(request);
      await fs.rm(request.dir, { recursive: true, force: true });
      return { ok: true, message: `已清理 ${request.dir}`, retained: false };
    },
  };
}
