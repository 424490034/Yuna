// info F41-Edge AI 引擎替换为 AutoPilot：AutoPilot DOM 工具集（替代 pageClickTool 等 9 个 elementIndex 工具）
// info 工具 name 保持 page_ 前缀（对齐 mapActionToTool，零改动），参数从 elementIndex 切换为 selector（#hashID）
// info execute 统一调用 autoPilotBridge.executeTool(action, params)，复用 RPC 层的 Playwright 级 DOM 操作
// info 设计原则：
// info   - selector 优先使用快照中的 #hashID（确定性、短），CSS 选择器仅作兼容回退
// info   - 共享 getActiveWebContents + runDomAction，减少重复
// info   - 危险操作（click/press）forceApproval=true，由 edgePageAgent F36 审批机制拦截

import type { WebContents } from 'electron';
import * as z from 'zod';
import type { AnyAgentTool } from '../../../../ai/tools/_shared/toolTypes';
import { autoPilotBridge, type BridgeToolResult } from '../autoPilotBridge';
import { getEdgeIpcBridge } from '../edgeIpcBridge';
import { getConversationId } from './sessionContext';

/** 异步 sleep（page_wait 工具用，主进程内等待，不走 RPC） */
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * 获取当前会话激活的 webContents
 * 失败时返回 null（调用方负责错误返回）
 */
export async function getActiveWebContents(): Promise<WebContents | null> {
  const conversationId = getConversationId();
  if (!conversationId) {
    return null;
  }
  try {
    return getEdgeIpcBridge().getTabWebContents(conversationId) ?? null;
  } catch {
    return null;
  }
}

/**
 * 统一执行 DOM 动作并序列化结果（对齐旧 pageActionTool 的 JSON.stringify 返回格式）
 * @param action  AutoPilot action 名（click/fill/type/select_option/press/hover/scroll/get_text/...）
 * @param params  动作参数（含 selector）
 */
export async function runDomAction(
  action: string,
  params: Record<string, unknown>,
): Promise<string> {
  const wc = await getActiveWebContents();
  if (!wc) {
    return JSON.stringify(
      { success: false, error: '当前会话无可用 webContents', errorCode: 'WEBCONTENTS_UNAVAILABLE' },
      null,
      2,
    );
  }
  const result: BridgeToolResult = await autoPilotBridge.executeTool(wc.id, action, params);
  return JSON.stringify(result, null, 2);
}

// ─── Schemas（selector 体系） ───

const clickSchema = z.object({
  selector: z.string().describe('目标元素的 #hashID（来自快照）或 CSS 选择器'),
  clickCount: z.number().describe('点击次数，默认 1').optional(),
});

const inputTextSchema = z.object({
  selector: z.string().describe('输入框的 #hashID 或 CSS 选择器'),
  text: z.string().max(10000).describe('要输入的文本'),
  clearBefore: z.boolean().describe('是否先清空（默认 true → fill 清空+填入；false → type 逐字符追加）').optional(),
});

const scrollSchema = z.object({
  selector: z.string().describe('滚动目标元素的 #hashID（不传则滚动整页）').optional(),
  direction: z.enum(['up', 'down', 'left', 'right']).describe('滚动方向').optional(),
  amount: z.number().min(1).max(100000).describe('滚动像素量（默认 500）').optional(),
});

const selectOptionSchema = z.object({
  selector: z.string().describe('下拉框的 #hashID 或 CSS 选择器'),
  value: z.string().max(1000).describe('按 value 选择（与 label 二选一）').optional(),
  label: z.string().max(1000).describe('按显示文本选择（与 value 二选一）').optional(),
});

const hoverSchema = z.object({
  selector: z.string().describe('目标元素的 #hashID 或 CSS 选择器'),
});

const pressKeySchema = z.object({
  selector: z.string().describe('目标元素的 #hashID（不传则针对当前焦点）').optional(),
  key: z.string().describe('按键名：Enter/Escape/Tab/ArrowDown 或 Control+a 等组合键'),
});

const getElementDetailSchema = z.object({
  selector: z.string().describe('目标元素的 #hashID 或 CSS 选择器'),
  attribute: z.string().describe('查询的属性名（如 value/checked/disabled/placeholder，不传则返回文本）').optional(),
});

const readContentSchema = z.object({
  maxDepth: z.number().min(1).max(20).describe('快照最大 DOM 深度（默认 12）').optional(),
  viewportOnly: z.boolean().describe('仅视口内节点（默认 false）').optional(),
});

const waitSchema = z.object({
  seconds: z.number().min(1).max(10).describe('等待秒数，默认 1，最大 10').optional(),
});

// ─── 工具定义 ───

/** page_click_element — 点击元素（Playwright 级完整事件链） */
const clickTool: AnyAgentTool = {
  name: 'page_click_element',
  description: '点击页面上指定元素（通过快照中的 #hashID 定位，触发完整 pointer/mouse/click 事件链）',
  parameters: clickSchema,
  forceApproval: true,
  category: 'browser',
  execute: async (params) =>
    runDomAction('click', {
      selector: params.selector,
      ...(params.clickCount ? { clickCount: params.clickCount } : {}),
    }),
};

/** page_input_text — 输入文本（默认 fill 清空+填入；clearBefore=false 时 type 逐字符） */
const inputTextTool: AnyAgentTool = {
  name: 'page_input_text',
  description: '在输入框中输入文本（默认先清空再填入；clearBefore=false 时逐字符输入以触发搜索建议等 input 事件）',
  parameters: inputTextSchema,
  category: 'browser',
  execute: async (params) => {
    const text = String(params.text ?? '');
    if (!text) {
      return JSON.stringify(
        { success: false, error: 'input_text 必须提供非空 text', errorCode: 'INVALID_VALUE' },
        null, 2,
      );
    }
    const useFill = params.clearBefore !== false;
    return runDomAction(useFill ? 'fill' : 'type', {
      selector: params.selector,
      value: text,
    });
  },
};

/** page_scroll — 滚动（direction+amount 转 deltaY/deltaX，可选滚动到元素） */
const scrollTool: AnyAgentTool = {
  name: 'page_scroll',
  description: '滚动页面或指定元素（按方向+像素量，或滚动到某元素）',
  parameters: scrollSchema,
  category: 'browser',
  execute: async (params) => {
    const amount = typeof params.amount === 'number' ? params.amount : 500;
    const direction = (params.direction ?? 'down') as 'up' | 'down' | 'left' | 'right';
    const deltaY = direction === 'down' ? amount : direction === 'up' ? -amount : 0;
    const deltaX = direction === 'right' ? amount : direction === 'left' ? -amount : 0;
    return runDomAction('scroll', {
      // info 无 selector 时滚动整页（body）
      selector: params.selector ?? 'body',
      deltaY,
      deltaX,
    });
  },
};

/** page_select_option — 选择下拉选项（原生 select + 自定义下拉，value/label 二选一） */
const selectOptionTool: AnyAgentTool = {
  name: 'page_select_option',
  description: '选择下拉框选项（支持原生 <select> 与 ElementPlus/AntD 自定义下拉，按 value 或显示文本选择）',
  parameters: selectOptionSchema,
  category: 'browser',
  execute: async (params) =>
    runDomAction('select_option', {
      selector: params.selector,
      ...(params.value !== undefined ? { value: params.value } : {}),
      ...(params.label !== undefined ? { label: params.label } : {}),
    }),
};

/** page_hover — 鼠标悬停（触发 mouseover/mouseenter，展开下拉/显示提示） */
const hoverTool: AnyAgentTool = {
  name: 'page_hover',
  description: '鼠标悬停在元素上（触发完整 pointer/mouse 事件链，用于展开下拉菜单、显示 tooltip 等）',
  parameters: hoverSchema,
  category: 'browser',
  execute: async (params) => runDomAction('hover', { selector: params.selector }),
};

/** page_press_key — 按键（支持 Enter/Tab/Escape 及 Control+a 等组合键） */
const pressKeyTool: AnyAgentTool = {
  name: 'page_press_key',
  description: '在元素上按键（支持 Enter/Escape/Tab/ArrowDown 等，及 Control+a/Shift+Enter 组合键）',
  parameters: pressKeySchema,
  forceApproval: true,
  category: 'browser',
  execute: async (params) =>
    runDomAction('press', {
      key: params.key,
      // info 无 selector 时让 RPC 层用 document.activeElement（传 body 兜底）
      selector: params.selector ?? 'body',
    }),
};

/** page_get_element_detail — 获取元素文本或属性 */
const getElementDetailTool: AnyAgentTool = {
  name: 'page_get_element_detail',
  description: '获取元素的文本内容或属性值（attribute 不传返回 textContent；传 value/checked/disabled 等返回对应属性）',
  parameters: getElementDetailSchema,
  category: 'browser',
  execute: async (params) =>
    runDomAction(params.attribute ? 'get_attr' : 'get_text', {
      selector: params.selector,
      ...(params.attribute ? { attribute: params.attribute } : {}),
    }),
};

/** page_read_content — 生成页面快照（含 #hashID 标注的结构化 DOM） */
const readContentTool: AnyAgentTool = {
  name: 'page_read_content',
  description: '生成当前页面快照（含 #hashID 标注的结构化 DOM，用于页面理解与元素定位）',
  parameters: readContentSchema,
  category: 'browser',
  execute: async (params) => {
    const wc = await getActiveWebContents();
    if (!wc) {
      return JSON.stringify(
        { success: false, error: '当前会话无可用 webContents', errorCode: 'WEBCONTENTS_UNAVAILABLE' },
        null,
        2,
      );
    }
    try {
      const result = await autoPilotBridge.generateSnapshot(wc.id, {
        ...(typeof params.maxDepth === 'number' ? { maxDepth: params.maxDepth } : {}),
        ...(typeof params.viewportOnly === 'boolean' ? { viewportOnly: params.viewportOnly } : {}),
      });
      return JSON.stringify({ success: true, data: result.snapshot, refStoreSize: result.refStoreSize }, null, 2);
    } catch (err) {
      return JSON.stringify(
        { success: false, error: err instanceof Error ? err.message : String(err), errorCode: 'SNAPSHOT_FAILED' },
        null,
        2,
      );
    }
  },
};

/** page_wait — 等待（主进程内 sleep，不走 RPC） */
const waitTool: AnyAgentTool = {
  name: 'page_wait',
  description: '等待指定秒数（用于等待页面加载、动画完成等，1-10 秒）',
  parameters: waitSchema,
  category: 'browser',
  execute: async (params) => {
    const seconds = typeof params.seconds === 'number' ? params.seconds : 1;
    await sleep(seconds * 1000);
    return JSON.stringify({ success: true, data: `已等待 ${seconds} 秒` }, null, 2);
  },
};

/**
 * AutoPilot DOM 工具集 — 替代旧的 9 个 elementIndex 工具
 * 工具 name 保持 page_ 前缀（mapActionToTool 零改动），参数切换为 selector 体系
 */
export const autopilotDomTools: AnyAgentTool[] = [
  clickTool,
  inputTextTool,
  scrollTool,
  selectOptionTool,
  hoverTool,
  pressKeyTool,
  getElementDetailTool,
  readContentTool,
  waitTool,
];
