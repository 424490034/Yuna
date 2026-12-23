// info 能力工具核心（主进程侧）：工具注册计划 + 结果转译 + 只读判定
// info 能力执行在 Bun worker 内完成，主进程只做门控、审批、路由与结果转译
// info 只读判定与 worker 侧共用同一份动作分档策略，保证两侧结论一致
// info 审批卡动作摘要（完整动作链 + 关键风险入参）实现于 capabilityActionSummary，本文件合并导出

import type { CapabilitySettings } from '../../../../../shared/ide/capabilitySettings';

// info 动作摘要公开入口：能力工具注册与审批卡共用同一份文案生成逻辑
export { describeCapabilityAction } from './capabilityActionSummary';
// info 链解析入口：方法链逐步语义拼接，供摘要生成与用例共用
export { chainActionLabels } from './capabilityActionLabels';

/** 能力工具注册计划 */
export interface CapabilityToolPlan {
  /** 统一浏览器工具是否对模型可见 */
  browserTool: boolean;
  /** 本次会话是否强制只使用内置浏览器 */
  forceBuiltinBrowser: boolean;
}

/** 模型可见内容块（文本） */
interface ModelTextPart {
  type: 'text';
  text: string;
}

/** 模型可见内容块（图片） */
interface ModelFilePart {
  type: 'file-data';
  data: string;
  mediaType: string;
}

/** 模型可见工具内容 */
export type ModelToolContent = {
  type: 'content';
  value: Array<ModelTextPart | ModelFilePart>;
};

/** 依据能力设置解析工具注册计划 */
export function resolveCapabilityToolPlan(
  _settings: CapabilitySettings,
  options?: { forceBuiltinBrowser?: boolean },
): CapabilityToolPlan {
  return {
    // info 模型始终看到同一工具面，运行时再根据能力可用性选择执行路径
    browserTool: true,
    // info 强制内置入口仅限制路由，不移除模型可见工具
    forceBuiltinBrowser: options?.forceBuiltinBrowser === true,
  };
}

/** 判定能力调用是否只读（决定审批分档） */
export function isReadOnlyCapabilityCall(toolName: string, params: unknown): boolean {
  if (toolName === 'browser') {
    return isReadOnlyBrowserAction(params);
  }
  return false;
}

/** 判定统一浏览器动作是否只读 */
export function isReadOnlyBrowserAction(params: unknown): boolean {
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    return false;
  }
  const action = (params as { action?: unknown }).action;
  // info 简化协议的状态/快照/截图与完整协议的标签列表/控制台/错误读取均只观察
  return (
    action === 'status' ||
    action === 'snapshot' ||
    action === 'screenshot' ||
    action === 'tabs' ||
    action === 'console' ||
    action === 'errors'
  );
}

/** 能力结果转模型可见内容（文本 + 图片） */
export function toModelToolContent(result: unknown): ModelToolContent {
  const value: Array<ModelTextPart | ModelFilePart> = [];
  const source = (result ?? {}) as {
    content?: { type: string; text?: string; data?: string; mimeType?: string }[];
    isError?: boolean;
  };
  for (const block of source.content ?? []) {
    if (block.type === 'text' && typeof block.text === 'string') {
      // info 能力执行错误按既有 error: 前缀约定呈现，模型可识别为失败而非正常输出
      value.push({
        type: 'text',
        text: source.isError === true ? `error: ${block.text}` : block.text,
      });
      continue;
    }
    if (block.type === 'image' && typeof block.data === 'string' && block.data.length > 0) {
      value.push({
        type: 'file-data',
        data: block.data,
        mediaType: typeof block.mimeType === 'string' ? block.mimeType : 'image/png',
      });
    }
  }
  return { type: 'content', value };
}
