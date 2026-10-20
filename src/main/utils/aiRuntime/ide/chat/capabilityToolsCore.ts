// info 能力工具核心（主进程侧）：工具注册计划 + 结果转译 + 只读判定
// info 能力执行在 Bun worker 内完成，主进程只做门控、审批与结果转译
// info 只读判定与 worker 侧共用同一份动作分档策略，保证两侧结论一致

import { isReadOnlyComputerAction } from '../../../ai/tools/ide/computerActionPolicy';
import type { CapabilitySettings } from '../../../../../shared/ide/capabilitySettings';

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
export function resolveCapabilityToolPlan(settings: CapabilitySettings): CapabilityToolPlan {
  return {
    browserTool: settings.browserEngine === 'external',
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
 * - tabs：仅列举受管标签页，无副作用，观察类
 * - open / close / run / call：会启动或释放浏览器、执行页面脚本、触发页面交互，执行类
 */
export function isReadOnlyBrowserAction(params: unknown): boolean {
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    return false;
  }
  const action = (params as { action?: unknown }).action;
  return action === 'tabs';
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
      // info 上游错误结果按既有 error: 前缀约定呈现，模型可识别为失败而非正常输出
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

/** 能力调用参数视图（只读取已知字段） */
interface CapabilityActionParams {
  action?: unknown;
  url?: unknown;
  name?: unknown;
  code?: unknown;
  fn?: unknown;
  read_only?: unknown;
  chain?: unknown;
}

/** 读取方法链首步的方法名 */
function firstChainMethod(chain: unknown): string {
  if (!Array.isArray(chain) || chain.length === 0) {
    return '';
  }
  const first = chain[0];
  if (!first || typeof first !== 'object') {
    return '';
  }
  const method = (first as { method?: unknown }).method;
  return typeof method === 'string' ? method : '';
}

/** 桌面方法的可读动作名 */
const DESKTOP_ACTION_LABELS: Record<string, string> = {
  capabilities: '读取桌面能力',
  displays: '枚举显示器',
  windows: '枚举窗口',
  window: '定位窗口',
  focusedWindow: '读取当前窗口',
  screenshot: '截取屏幕',
  elementAt: '读取坐标处元素',
  focusedElement: '读取当前焦点元素',
  ref: '读取无障碍节点',
  click: '点击',
  doubleClick: '双击',
  move: '移动指针',
  drag: '拖拽',
  scroll: '滚动',
  type: '输入文本',
  press: '按键',
  'clipboard.read': '读取剪贴板',
  'clipboard.write': '写入剪贴板',
  ax: '读取窗口无障碍树',
  find: '查找元素',
  raise: '置前窗口',
  setValue: '设置元素值',
  perform: '执行元素动作',
  focus: '聚焦元素',
  bounds: '读取元素位置',
  attributes: '读取元素属性',
  actions: '读取元素可用动作',
  parent: '读取父元素',
  children: '读取子元素',
  value: '读取元素值',
};

/** 浏览器方法的可读动作名 */
const BROWSER_ACTION_LABELS: Record<string, string> = {
  goto: '打开网址',
  back: '后退',
  forward: '前进',
  reload: '刷新',
  title: '读取标题',
  url: '读取网址',
  text: '读取页面文本',
  html: '读取页面 HTML',
  value: '读取输入值',
  attr: '读取元素属性',
  count: '统计匹配元素',
  box: '读取元素位置',
  styles: '读取元素样式',
  isVisible: '判断元素可见',
  isEnabled: '判断元素可用',
  isChecked: '判断元素选中',
  click: '点击元素',
  dblclick: '双击元素',
  hover: '悬停元素',
  focus: '聚焦元素',
  check: '勾选元素',
  uncheck: '取消勾选',
  type: '输入文本',
  fill: '填充输入框',
  press: '按键',
  select: '选择下拉项',
  uploadFile: '上传文件',
  waitFor: '等待元素',
  waitForSelector: '等待选择器',
  waitForUrl: '等待网址',
  waitForText: '等待文本',
  ariaSnapshot: '读取无障碍树',
  observe: '观察页面元素',
  screenshot: '截取页面',
  evaluate: '执行页面脚本',
  emulate: '模拟设备环境',
  clipboardWrite: '写入剪贴板',
  clipboardRead: '读取剪贴板',
  route: '拦截网络请求',
};

/**
 * 生成能力调用的可读动作摘要（供审批卡展示，避免只显示原始工具名）。
 * 未知动作退化为「执行 <工具名> 动作」，保证审批卡始终有可读内容。
 */
export function describeCapabilityAction(toolName: string, params: unknown): string {
  const view = (params ?? {}) as CapabilityActionParams;
  const action = typeof view.action === 'string' ? view.action : '';
  if (toolName === 'computer') {
    if (action === 'call') {
      const method = firstChainMethod(view.chain);
      const label = DESKTOP_ACTION_LABELS[method] ?? (method ? `执行 ${method}` : '执行桌面动作');
      return label;
    }
    if (action === 'run') {
      return view.read_only === true ? '只读执行桌面脚本' : '执行桌面脚本（可写）';
    }
    if (action === 'close') {
      return '关闭桌面会话';
    }
    return '读取桌面能力';
  }
  if (toolName === 'browser') {
    if (action === 'open') {
      const url = typeof view.url === 'string' ? view.url : '';
      return url ? `打开网页 ${url}` : '打开网页';
    }
    if (action === 'call') {
      const method = firstChainMethod(view.chain);
      const label = BROWSER_ACTION_LABELS[method] ?? (method ? `执行 ${method}` : '执行浏览器动作');
      return label;
    }
    if (action === 'run') {
      return '执行页面脚本';
    }
    if (action === 'close') {
      return '关闭浏览器标签页';
    }
    return '列举浏览器标签页';
  }
  return `执行 ${toolName} 动作`;
}
