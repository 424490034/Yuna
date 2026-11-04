// info 能力工具核心（主进程侧）：工具注册计划 + 结果转译 + 只读判定
// info 能力执行在 Bun worker 内完成，主进程只做门控、审批与结果转译
// info 只读判定与 worker 侧共用同一份动作分档策略，保证两侧结论一致
// info 审批卡动作摘要（完整动作链 + 关键风险入参）实现于 capabilityActionSummary，本文件合并导出

import { isReadOnlyComputerAction } from '../../../ai/tools/ide/computerActionPolicy';
import type { CapabilitySettings } from '../../../../../shared/ide/capabilitySettings';

// info 动作摘要公开入口：能力工具注册与审批卡共用同一份文案生成逻辑
export { describeCapabilityAction } from './capabilityActionSummary';
// info 链解析入口：方法链逐步语义拼接，供摘要生成与用例共用
export { chainActionLabels } from './capabilityActionLabels';

/** 能力工具注册计划 */
export interface CapabilityToolPlan {
  /** 是否注册外置浏览器工具 */
  browserTool: boolean;
  /** 是否注册电脑操作工具 */
  computerTool: boolean;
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

/** 依据能力设置解析工具注册计划（引擎互斥 + 电脑操作开关） */
export function resolveCapabilityToolPlan(
  settings: CapabilitySettings,
  options?: { forceBuiltinBrowser?: boolean }
): CapabilityToolPlan {
  return {
    // info Edge 内嵌浏览器窗口始终使用内置 webview，不受全局外置引擎设置影响
    browserTool: options?.forceBuiltinBrowser ? false : settings.browserEngine === 'external',
    computerTool: settings.computerEnabled === true,
  };
}

/** 判定能力调用是否只读（决定审批分档） */
export function isReadOnlyCapabilityCall(toolName: string, params: unknown): boolean {
  if (toolName === 'computer') {
    return isReadOnlyComputerAction(params);
  }
  if (toolName === 'browser') {
    return isReadOnlyBrowserAction(params);
  }
  return false;
}

/**
 * 判定外置浏览器动作是否只读
 * - tabs / console / errors：仅读取受管标签页或捕获缓冲，无副作用，观察类
 * - open / close / run / call：会启动或释放浏览器、执行页面脚本、触发页面交互，执行类
 */
export function isReadOnlyBrowserAction(params: unknown): boolean {
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    return false;
  }
  const action = (params as { action?: unknown }).action;
  return action === 'tabs' || action === 'console' || action === 'errors';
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

