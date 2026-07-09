// info Feature 接口定义
// info 参考 cherry-studio src/main/ai/runtime/aiSdk/params/feature.ts
// info 声明式插件：每个 Feature 独立可测试，按 Provider 差异注入适配逻辑
// info 第四轮同步：新增 contributeStopConditions（A7），与 cherry-studio 接口对齐

import type { AiPlugin } from '../../aiCore/core/plugins/types';
import type { StopCondition, ToolSet } from 'ai';

import type { AgentLoopHooks } from './types';
import type { RequestScope } from './scope';

// info 请求 Feature 接口
// info Feature 是声明式插件，通过 applies() 门控和 contributeModelAdapters() 注入 AI SDK 插件
export interface RequestFeature {
  // info 稳定标识符，用于错误日志和可观测性快照
  readonly name: string;

  // info 激活门控。返回 false 跳过此 Feature。
  // info 未定义 ⇒ 始终激活。错误被捕获并视为 false。
  applies?(scope: RequestScope): boolean;

  // info AI SDK 插件贡献 — 返回 AiPlugin 数组
  // info 用于模型适配（anthropic-cache, qwen-thinking 等）
  contributeModelAdapters?(scope: RequestScope): AiPlugin[];

  // info Agent 循环钩子贡献
  // info 多个 Feature 的同名钩子由 composeHooks 合并
  contributeHooks?(scope: RequestScope): Partial<AgentLoopHooks>;

  // info 循环停止条件贡献 — OR 合并到 AgentOptions.stopWhen
  // info 任一条件返回 true 时，Agent 循环在当前步边界干净退出
  // info 第四轮同步 A7：对齐 cherry-studio contributeStopConditions
  // info 使用场景：steerYield（流式中途追加指令让步）、Edge done 检测等
  contributeStopConditions?(scope: RequestScope): StopCondition<ToolSet>[];
}
