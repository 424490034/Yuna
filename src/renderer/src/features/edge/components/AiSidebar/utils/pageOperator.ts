// info F37-AI浏览器智能体 页面操作模块
// info 负责执行 AI 决策的页面操作（click/type/scroll/select/hover/press/get_element_detail）
// info 通过 EdgeWebViewRef.executePageAction 注入 IIFE 脚本到 WebView 内部页面执行

import type { EdgeWebViewRef } from '../../EdgeWebView';
import type {
  PageActionError,
  PageActionKind,
  PageActionResponse,
} from '../../../../../../../main/utils/aiRuntime/agents/edge/types';
import { buildHelperFunctions } from './pageOperatorScripts/helpers';
import { buildClickAction, buildHoverAction } from './pageOperatorScripts/clickHoverActions';
import { buildTypeAction, buildPressAction } from './pageOperatorScripts/typePressActions';
import { buildScrollAction, buildSelectAction } from './pageOperatorScripts/scrollSelectActions';
import {
  buildGetElementDetailAction,
} from './pageOperatorScripts/extractActions';
import { inferRendererErrorCode } from './pageErrorCode';

// info 页面操作参数（对齐接口设计文档中的各操作请求参数）
export interface PageActionExecuteOptions {
  // info 目标元素 CSS 选择器（由 main process 从 elementIndexMap 查询得到）
  selector?: string;
  // info 输入文本（type 操作时使用）
  text?: string;
  // info 是否先清空已有内容（type 操作时使用，默认 true）
  clearBefore?: boolean;
  // info 是否使用 nativeInputValueSetter（type 操作时使用，默认 true）
  useNativeSetter?: boolean;
  // info 选择值（select 操作时使用）
  value?: string;
  // info 滚动方向（scroll 操作时使用）
  direction?: 'up' | 'down' | 'left' | 'right';
  // info 滚动量（scroll 操作时使用，默认 500）
  amount?: number;
  // info 按键名（press 操作时使用）
  key?: string;
}

// info 支持的按键名列表（对齐接口设计文档 page_press_key 的 INVALID_KEY 错误码）
const SUPPORTED_KEYS = [
  'Enter', 'Escape', 'Tab', 'Backspace', 'Delete',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'Home', 'End', 'PageUp', 'PageDown',
  ' ', 'Space',
] as const;

// info 支持的按键集合（用于 O(1) 成员检查，避免 includes 的类型 narrowing 问题）
const SUPPORTED_KEYS_SET: ReadonlySet<string> = new Set(SUPPORTED_KEYS);

// info 默认参数值
const DEFAULT_SCROLL_AMOUNT = 500;
const DEFAULT_CLEAR_BEFORE = true;
const DEFAULT_USE_NATIVE_SETTER = true;

// info 文本截断限制
const OUTER_HTML_LIMIT = 2000;
const INNER_TEXT_LIMIT = 1000;

/**
 * 构建页面操作的 IIFE 注入脚本
 * 在 WebView 内部页面执行，根据 action 类型执行不同的页面操作
 * @param action 操作类型
 * @param options 操作参数
 * @returns IIFE 脚本字符串
 */
function buildActionScript(action: PageActionKind, options: PageActionExecuteOptions): string {
  // info 解析操作参数并应用默认值
  const selector = options.selector || '';
  const text = options.text || '';
  const clearBefore = options.clearBefore ?? DEFAULT_CLEAR_BEFORE;
  const useNativeSetter = options.useNativeSetter ?? DEFAULT_USE_NATIVE_SETTER;
  const value = options.value || '';
  const direction = options.direction || 'down';
  const amount = options.amount ?? DEFAULT_SCROLL_AMOUNT;
  const key = options.key || '';

  // info 通过 JSON.stringify 注入参数，避免字符串拼接导致的转义问题
  const params = JSON.stringify({
    action,
    selector,
    text,
    clearBefore,
    useNativeSetter,
    value,
    direction,
    amount,
    key,
    outerHtmlLimit: OUTER_HTML_LIMIT,
    innerTextLimit: INNER_TEXT_LIMIT,
  });

  // info 拼接 IIFE 脚本：参数 + 辅助函数 + 各操作执行函数 + 主流程分发
  // info 使用 async IIFE：各 executeXxx 均为 async function 且内部 await 等待页面响应，
  // info 外层必须 async 才能合法使用 await，否则整段脚本解析失败（SyntaxError）
  // info Electron executeJavaScript 会自动 await 脚本求值出的 Promise 并以其 resolve 值兑现
  return `
(async () => {
  const params = ${params};
  // info F37 调试探针：确认脚本是否真正执行（用于排查 Script failed to execute）
  try { console.log('[F37-INJECT][action:' + params.action + '] start url=' + location.href + ' ready=' + document.readyState); } catch (e) {}
  ${buildHelperFunctions()}
  ${buildClickAction()}
  ${buildTypeAction()}
  ${buildScrollAction()}
  ${buildSelectAction()}
  ${buildHoverAction()}
  ${buildPressAction()}
  ${buildGetElementDetailAction()}
  // info ===== 主流程 =====
  try {
    // info 捕获操作结果，便于注入完成后打印（排查返回值序列化问题）
    let actionResult;
    switch (params.action) {
      case 'click': actionResult = await executeClick(); break;
      case 'type': actionResult = await executeType(); break;
      case 'scroll': actionResult = await executeScroll(); break;
      case 'select': actionResult = await executeSelect(); break;
      case 'hover': actionResult = await executeHover(); break;
      case 'press': actionResult = await executePress(); break;
      case 'get_element_detail': actionResult = executeGetElementDetail(); break;
      default: actionResult = createError('INVALID_KEY', '不支持的操作类型：' + params.action); break;
    }
    // info F37 调试探针：打印注入结果摘要（若此日志出现但外层仍报 Script failed to execute，则为返回值序列化问题）
    try {
      console.log('[F37-INJECT][action:' + params.action + '] result summary: ' + JSON.stringify({
        success: actionResult && actionResult.success,
        keys: actionResult ? Object.keys(actionResult) : [],
      }));
    } catch (e) {}
    return actionResult;
  } catch (err) {
    // info F37 调试探针：打印运行时错误
    try { console.log('[F37-INJECT][action:' + params.action + '] runtime error: ' + (err && err.message || String(err)) + ' stack=' + (err && err.stack ? err.stack : '')); } catch (e) {}
    return createError('TIMEOUT', '操作执行失败：' + (err && err.message || String(err)));
  }
})();
`;
}

/**
 * 页面操作器
 * 通过注入 IIFE 脚本到 WebView，执行 AI 决策的页面操作
 */
export class PageOperator {
  /**
   * 执行页面操作
   * @param webViewRef WebView 引用
   * @param action 操作类型
   * @param options 操作参数
   * @returns 操作结果（成功返回对应 Result 类型，失败返回 PageActionError）
   */
  async execute(
    webViewRef: React.RefObject<EdgeWebViewRef | null>,
    action: PageActionKind,
    options: PageActionExecuteOptions = {},
  ): Promise<PageActionResponse> {
    try {
      // info 检查 WebView ref 是否可用
      if (!webViewRef.current) {
        return {
          success: false,
          error: 'WebView 未就绪',
          errorCode: 'WEBVIEW_NOT_READY',
        };
      }

      // info press 操作的 key 参数校验
      if (action === 'press') {
        if (!options.key) {
          return {
            success: false,
            error: '按键操作必须提供 key 参数',
            errorCode: 'INVALID_KEY',
          };
        }
        if (!SUPPORTED_KEYS_SET.has(options.key)) {
          return {
            success: false,
            error: '不支持的按键：' + options.key + '，支持的按键：' + SUPPORTED_KEYS.join(', '),
            errorCode: 'INVALID_KEY',
          };
        }
      }

      // info type 操作的 text 参数校验
      if (action === 'type' && !options.text) {
        return {
          success: false,
          error: '输入操作必须提供 text 参数',
          errorCode: 'INVALID_VALUE',
        };
      }

      // info select 操作的 value 参数校验
      if (action === 'select' && !options.value) {
        return {
          success: false,
          error: '选择操作必须提供 value 参数',
          errorCode: 'INVALID_VALUE',
        };
      }

      // info 构建操作脚本
      const script = buildActionScript(action, options);

      // info 通过 WebView 注入脚本执行
      const result = await webViewRef.current.executePageAction(action, script);

      // info 校验返回结果
      if (!result || typeof result !== 'object') {
        return {
          success: false,
          error: '操作脚本返回无效结果',
          errorCode: 'TIMEOUT',
        };
      }

      // info 返回操作结果（成功或失败）
      return result as PageActionResponse;
    } catch (err) {
      // info WebView 执行失败（如 CSP 阻止、WebView 未加载完成、导航中 guest 不可执行）
      const errorMessage = err instanceof Error ? err.message : String(err);
      const errorCode: PageActionError['errorCode'] = inferRendererErrorCode(errorMessage);
      return {
        success: false,
        error: errorMessage,
        errorCode,
      };
    }
  }
}

// info 创建页面操作器单例
let pageOperatorInstance: PageOperator | null = null;

/**
 * 获取页面操作器单例
 * @returns PageOperator 实例
 */
export function getPageOperator(): PageOperator {
  if (!pageOperatorInstance) {
    pageOperatorInstance = new PageOperator();
  }
  return pageOperatorInstance;
}

/**
 * 重置页面操作器单例（仅供测试使用）
 */
export function resetPageOperator(): void {
  pageOperatorInstance = null;
}
