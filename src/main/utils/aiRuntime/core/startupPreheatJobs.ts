/**
 * 启动分片预热任务定义
 *
 * 口径：
 * - 三处重初始化（会话转录索引、知识启动恢复、插件注册表）在此转为延迟加载 + 分片预热；
 * - 重模块一律在任务执行时动态 import，预热调度本身不进入启动静态依赖图；
 * - 各任务只做只读预热（打开/巡检/枚举），不改变业务状态，失败由协调器隔离。
 */

import {
  END_SLICE,
  type SlicedWork,
} from './slicedWork';
import type { PreheatJob, PreheatSlicer } from './startupPreheat';

/** 预热依赖：由接线层注入路径，便于测试与多宿主 */
export interface StartupPreheatDeps {
  /** 会话存储根（默认 userData/yuna-sessions） */
  sessionsRoot: string;
  /** 用户插件根（默认 userData/yuna-plugins） */
  userPluginsRoot: string;
}

/** 预热任务标识 */
export const STARTUP_PREHEAT_JOB_IDS = {
  /** 会话转录索引 */
  transcriptIndex: 'session-transcript-index',
  /** 知识启动恢复 */
  knowledgeRecovery: 'knowledge-startup-recovery',
  /** 插件注册表 */
  pluginRegistry: 'plugin-registry',
} as const;

/**
 * 会话转录索引预热：打开索引库并校准 FTS 收录
 *
 * @param sessionsRoot 会话存储根
 * @returns 预热任务
 */
function createTranscriptIndexJob(sessionsRoot: string): PreheatJob {
  return {
    id: STARTUP_PREHEAT_JOB_IDS.transcriptIndex,
    async run(slicer: PreheatSlicer) {
      // 延迟加载索引核心与连接层，避免进入启动静态依赖图
      const [{ defaultTranscriptIndexDbPath }, { openTranscriptIndex }] = await Promise.all([
        import('../ide/session/sessionTranscriptIndexCore'),
        import('../ide/session/sessionTranscriptIndexDb'),
      ]);
      const dbPath = defaultTranscriptIndexDbPath(sessionsRoot);
      let mode: string | undefined;
      const work: SlicedWork = (function* () {
        // 已知长步骤：建表/索引迁移/FTS 校准，另起分片执行
        yield END_SLICE;
        const handle = openTranscriptIndex(dbPath);
        if (!handle) {
          return;
        }
        mode = handle.diagnostics().mode;
        yield;
      })();
      await slicer.runGenerator(work);
      return { mode };
    },
  };
}

/**
 * 知识启动恢复预热：巡检知识库索引一致性（只读，不触发修复）
 *
 * @returns 预热任务
 */
function createKnowledgeRecoveryJob(): PreheatJob {
  return {
    id: STARTUP_PREHEAT_JOB_IDS.knowledgeRecovery,
    async run(slicer: PreheatSlicer) {
      // 先让出：动态加载与首次查询都算预热成本，不应挤在当前帧
      if (!(await slicer.yieldIfDue())) {
        return;
      }
      const { KnowledgeStartupRecovery } = await import('./KnowledgeStartupRecovery');
      // 巡检结果逐库处理，分片让出由 KnowledgeStartupRecovery 内部完成
      const unhealthy = await KnowledgeStartupRecovery.prewarmIndexConsistency(slicer);
      return { unhealthy };
    },
  };
}

/**
 * 插件注册表预热：枚举用户根下的已安装插件
 *
 * @param userPluginsRoot 用户插件根
 * @returns 预热任务
 */
function createPluginRegistryJob(userPluginsRoot: string): PreheatJob {
  return {
    id: STARTUP_PREHEAT_JOB_IDS.pluginRegistry,
    async run(slicer: PreheatSlicer) {
      // 先让出：动态加载与首次枚举都算预热成本
      if (!(await slicer.yieldIfDue())) {
        return;
      }
      const { collectPluginsAtRoot } = await import('../plugins/pluginRegistry');
      const plugins = await collectPluginsAtRoot({
        root: userPluginsRoot,
        projectOverrides: {},
        scope: 'user',
      });
      // 枚举结果逐插件处理，分片间让出主线程
      for (let index = 0; index < plugins.length; index += 1) {
        if (!(await slicer.yieldIfDue())) {
          return;
        }
      }
      return { plugins: plugins.length };
    },
  };
}

/**
 * 构造启动预热任务列表
 *
 * @param deps 预热依赖路径
 * @returns 预热任务列表
 */
export function buildStartupPreheatJobs(deps: StartupPreheatDeps): PreheatJob[] {
  return [
    createTranscriptIndexJob(deps.sessionsRoot),
    createKnowledgeRecoveryJob(),
    createPluginRegistryJob(deps.userPluginsRoot),
  ];
}
