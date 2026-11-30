/**
 * cordisJobsService — cordis `ctx.jobs` 服务（宿主侧实现）。
 *
 * 背景：`@deepseek-ai/dsh-jobs` 只提供抽象注册表（无本地实现包），
 * 生态插件（如 `dsh-tool-jobs`）通过 `ctx.jobs` 启动/读取/终止后台任务。
 * 本模块提供符合该契约的进程内实现，任务归属按会话 id 隔离。
 *
 * 口径：
 *   - 结算 first-wins；终止幂等；读取未结算任务返回空增量
 *   - 归属缺失的任务对任意调用方可见（与契约一致）
 */
import type {
  IdeCordisJobDoneListener,
  IdeCordisJobHooks,
  IdeCordisJobRegistry,
  IdeCordisJobSnapshot,
  IdeCordisJobStart,
  IdeCordisJobStatus,
  IdeCordisJobsChangedListener,
} from './cordisJobsService.types';

/** 任务 id 序号（`<kind>-N`） */
let jobCounter = 0;

/** 内部任务记录 */
interface JobRecord {
  /** 可变快照（对外始终返回副本） */
  snapshot: IdeCordisJobSnapshot;
  /** 生产方句柄 */
  hooks: IdeCordisJobHooks;
  /** 结算 Promise（等待者共享） */
  settled: Promise<IdeCordisJobSnapshot>;
  /** 结算 resolve */
  resolveSettled: (snapshot: IdeCordisJobSnapshot) => void;
  /** 终态输出（生产方无流式读取时使用） */
  finalOutput?: string;
  /** 流式读取游标 */
  readCursor: number;
}

/** 复制快照（对外不暴露内部可变对象） */
function copySnapshot(snapshot: IdeCordisJobSnapshot): IdeCordisJobSnapshot {
  return { ...snapshot };
}

/** 生成任务 id */
function nextJobId(kind: string): string {
  jobCounter += 1;
  return `${kind}-${jobCounter}`;
}

/**
 * 创建 jobs 注册表实例
 *
 * @returns 符合 cordis `ctx.jobs` 契约的注册表
 */
export function createCordisJobsRegistry(): IdeCordisJobRegistry & Record<string, unknown> {
  /** 任务表 */
  const jobs = new Map<string, JobRecord>();
  /** 完成监听器 */
  const listeners = new Set<IdeCordisJobDoneListener>();
  /** 可见集变化监听器 */
  const changedListeners = new Set<IdeCordisJobsChangedListener>();

  /**
   * 通知可见集发生变化（登记 / stopping / 结算 / 清理）
   *
   * @param ownerSession 归属会话 id（无归属任务变化传 undefined）
   */
  const notifyChanged = (ownerSession?: string): void => {
    for (const listener of changedListeners) {
      try {
        listener(ownerSession);
      } catch {
        // info 单个观察者抛错不影响其余
      }
    }
  };

  /**
   * 读取任务记录（未知任务 fail-loud）
   *
   * @param id 任务 id
   * @returns 任务记录
   */
  const requireRecord = (id: string): JobRecord => {
    const record = jobs.get(id);
    if (!record) {
      throw new Error(`unknown job ${JSON.stringify(id)}`);
    }
    return record;
  };

  /**
   * 提交结算（first-wins）并通知监听器
   *
   * @param record 任务记录
   * @param status 终态
   * @param detail 类型特有描述
   * @param output 最终输出
   */
  const settle = (
    record: JobRecord,
    status: 'completed' | 'killed' | 'failed',
    detail?: string,
    output?: string,
  ): void => {
    if (record.snapshot.status === 'completed' || record.snapshot.status === 'killed' || record.snapshot.status === 'failed') {
      return;
    }
    record.snapshot.status = status;
    record.snapshot.finishedAt = Date.now();
    if (detail) {
      record.snapshot.detail = detail;
    }
    if (typeof output === 'string') {
      record.finalOutput = output;
    }
    const snapshot = copySnapshot(record.snapshot);
    record.resolveSettled(snapshot);
    for (const listener of listeners) {
      try {
        // info 监听器返回的 Promise 只观察不等待（契约要求）
        void listener(copySnapshot(record.snapshot));
      } catch {
        // info 单个监听器抛错不影响其余
      }
    }
    // info 结算同样改变可见集（状态由 running/stopping 变为终态）
    notifyChanged(record.snapshot.ownerSession);
  };

  const registry: IdeCordisJobRegistry = {
    start(spec: IdeCordisJobStart): string {
      const id = nextJobId(spec.kind);
      let resolveSettled: (snapshot: IdeCordisJobSnapshot) => void = () => undefined;
      const settled = new Promise<IdeCordisJobSnapshot>((resolve) => {
        resolveSettled = resolve;
      });
      const record: JobRecord = {
        snapshot: {
          id,
          kind: spec.kind,
          label: spec.label,
          ...(spec.ownerSession ? { ownerSession: spec.ownerSession } : {}),
          status: 'running',
          startedAt: Date.now(),
          reported: false,
        },
        hooks: { cancel: () => undefined, done: Promise.resolve({ status: 'completed' }) },
        settled,
        resolveSettled,
        readCursor: 0,
      };
      // info 先登记再 run：run 抛错时按 failed 结算，不留下悬挂记录
      jobs.set(id, record);
      // info 登记即改变可见集
      notifyChanged(record.snapshot.ownerSession);
      try {
        const hooks = spec.run();
        record.hooks = hooks;
        void hooks.done.then(
          (outcome) => {
            settle(record, outcome.status, outcome.detail, outcome.output);
          },
          () => {
            settle(record, 'failed');
          },
        );
      } catch (error) {
        settle(record, 'failed', error instanceof Error ? error.message : String(error));
      }
      return id;
    },

    list(ownerSession?: string): IdeCordisJobSnapshot[] {
      return [...jobs.values()]
        .filter((record) => {
          const owner = record.snapshot.ownerSession;
          // info 无归属任务对任意调用方可见；有归属任务仅归属方可见
          return owner === undefined || owner === ownerSession;
        })
        .map((record) => copySnapshot(record.snapshot));
    },

    get(id: string): IdeCordisJobSnapshot {
      return copySnapshot(requireRecord(id).snapshot);
    },

    read(id: string): { text: string; snapshot: IdeCordisJobSnapshot } {
      const record = requireRecord(id);
      const terminal = isTerminal(record.snapshot.status);
      // info 终态读取：幂等返回最终输出并标记已上报
      if (terminal) {
        record.snapshot.reported = true;
        return {
          text: record.finalOutput ?? '',
          snapshot: copySnapshot(record.snapshot),
        };
      }
      // info 活动任务：返回自上次读取以来的增量
      if (!record.hooks.readOutput) {
        return { text: '', snapshot: copySnapshot(record.snapshot) };
      }
      const full = record.hooks.readOutput();
      const delta = full.slice(record.readCursor);
      record.readCursor = full.length;
      return { text: delta, snapshot: copySnapshot(record.snapshot) };
    },

    kill(id: string, reason?: string): 'requested' | 'already-finished' {
      const record = requireRecord(id);
      if (isTerminal(record.snapshot.status)) {
        return 'already-finished';
      }
      record.snapshot.status = 'stopping';
      record.snapshot.reported = true;
      // info 进入 stopping 同样改变可见集（观察者需重读状态）
      notifyChanged(record.snapshot.ownerSession);
      try {
        record.hooks.cancel(reason);
      } catch {
        // info 生产方取消失败：强制按失败结算，不假装工作已停止
        settle(record, 'failed', 'cancel failed');
      }
      return 'requested';
    },

    async wait(id: string, timeoutMs: number): Promise<IdeCordisJobSnapshot> {
      const record = requireRecord(id);
      if (isTerminal(record.snapshot.status)) {
        return copySnapshot(record.snapshot);
      }
      const timeout = new Promise<IdeCordisJobSnapshot>((resolve) => {
        const timer = setTimeout(() => resolve(copySnapshot(record.snapshot)), timeoutMs);
        // info 定时器不阻止进程退出
        if (typeof timer.unref === 'function') {
          timer.unref();
        }
      });
      return Promise.race([record.settled, timeout]);
    },

    onJobDone(listener: IdeCordisJobDoneListener): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    onJobsChanged(listener: IdeCordisJobsChangedListener): () => void {
      changedListeners.add(listener);
      // info 订阅即通知一次：观察者按「重读而非累积增量」的语义初始化
      try {
        listener(undefined);
      } catch {
        // info 初始通知失败不影响订阅本身
      }
      return () => {
        changedListeners.delete(listener);
      };
    },

    attachController(): () => void {
      // info 本实现无独立控制器资源，仅维持契约形状
      return () => undefined;
    },
  };

  return registry as IdeCordisJobRegistry & Record<string, unknown>;
}

/**
 * 判断是否为终态
 *
 * @param status 任务状态
 * @returns 是否终态
 */
function isTerminal(status: IdeCordisJobStatus): boolean {
  return status === 'completed' || status === 'killed' || status === 'failed';
}
