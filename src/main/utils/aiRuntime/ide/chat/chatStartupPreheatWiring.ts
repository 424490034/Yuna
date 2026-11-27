/**
 * IDE 聊天启动分片预热接线
 *
 * 口径：
 * - 在聊天分词预热之后延迟调度三处重初始化的分片预热；
 * - 预热依赖的分片核心与任务定义在此动态加载，不进入聊天服务的启动静态依赖图；
 * - 预热全程失败静默降级并记录，不影响聊天主流程。
 */

import path from 'node:path';
import { app } from 'electron';
import { aiLogger } from '../../../logger';
import { createPreheatRunner, type PreheatRunner } from '../../core/startupPreheat';
import { buildStartupPreheatJobs } from '../../core/startupPreheatJobs';

/** 聊天启动预热总预算（毫秒）：有界让出，超时即停 */
const CHAT_STARTUP_PREHEAT_BUDGET_MS = 1_500;

/** 默认会话存储根目录名（userData 下） */
const SESSIONS_DIR_NAME = 'yuna-sessions';

/** 默认用户插件根目录名（userData 下；自定义根仅在首次真实使用时就绪，不影响预热） */
const PLUGINS_DIR_NAME = 'yuna-plugins';

/** 模块级预热器：保证重复调度只跑一次 */
let chatStartupPreheatRunner: PreheatRunner | null = null;

/**
 * 构造聊天启动预热器（延迟求值依赖，避免接线期同步加载插件子系统）
 *
 * @returns 幂等预热器
 */
function resolveChatStartupPreheatRunner(): PreheatRunner {
  if (chatStartupPreheatRunner) {
    return chatStartupPreheatRunner;
  }
  chatStartupPreheatRunner = createPreheatRunner(() => {
    const userData = app.getPath('userData');
    return {
      jobs: buildStartupPreheatJobs({
        sessionsRoot: path.join(userData, SESSIONS_DIR_NAME),
        userPluginsRoot: path.join(userData, PLUGINS_DIR_NAME),
      }),
      budgetMs: CHAT_STARTUP_PREHEAT_BUDGET_MS,
      onError: (jobId, error) => {
        aiLogger.warn(
          `[ide-chat] 启动分片预热任务失败: job=${jobId} error=${error instanceof Error ? error.message : String(error)}`,
        );
      },
    };
  });
  return chatStartupPreheatRunner;
}

/**
 * 调度聊天启动分片预热（幂等、非阻塞）
 *
 * 重复调用复用同一预热器，不会重复执行预热任务。
 */
export function scheduleChatStartupPreheat(): void {
  const runner = resolveChatStartupPreheatRunner();
  void runner.start().then(
    (summary) => {
      if (summary.budgetExhausted) {
        aiLogger.info('[ide-chat] 启动分片预热达到总预算上限，剩余任务已放弃');
      }
    },
    (error) => {
      aiLogger.warn(`[ide-chat] 启动分片预热异常: ${String(error)}`);
    },
  );
}

/** 复位预热器（仅测试使用） */
export function resetChatStartupPreheatForTests(): void {
  chatStartupPreheatRunner?.reset();
  chatStartupPreheatRunner = null;
}
