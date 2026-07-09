// info F37-AI浏览器智能体 PageController 桥接模块
// info 封装 @page-agent/page-controller 的 IIFE bundle，通过 webContents.executeJavaScript 注入 webview
// info 替代原有的 elementIndexStore + EdgeIpcBridge.executeAction IPC 路径
// info 设计原则：
// info   - 无 IPC 往返（不走 renderer），直接调用 webContents.executeJavaScript
// info   - 缓存 IIFE 脚本内容，避免重复读盘
// info   - 按需注入（webview did-finish-load 后注入一次）
// info   - 保持 ActionResult 格式兼容（{success, message} → 现有 formatResult）

import { app, webContents } from 'electron';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { aiLogger } from '../../../logger';

// info IIFE 脚本缓存（延迟加载）
let iifeScriptCache: string | null = null;

// info 已注入的 webContents id 集合（避免重复注入）
const injectedWebContents = new Set<number>();

// info 日志前缀
const LOG_PREFIX = '[PageControllerBridge]';

/**
 * 获取 IIFE 脚本内容（延迟加载 + 缓存）
 * 查找顺序：resources/ → page-agent dist/
 */
function getIifeScript(): string {
  if (iifeScriptCache) return iifeScriptCache;

  const searchPaths = [
    // info 主路径：从 app.getAppPath() 解析 resources/ 目录（dev/prod 通用）
    join(app.getAppPath(), 'resources', 'page-controller-iife.js'),
    // info 备选：从 cwd 解析（electron dev 时 cwd 通常在项目根目录）
    join(process.cwd(), 'resources', 'page-controller-iife.js'),
  ];

  for (const filePath of searchPaths) {
    if (existsSync(filePath)) {
      aiLogger.info(`${LOG_PREFIX} 加载 IIFE: ${filePath}`);
      iifeScriptCache = readFileSync(filePath, 'utf-8');
      return iifeScriptCache!;
    }
  }

  throw new Error(
    `${LOG_PREFIX} 未找到 page-controller IIFE 脚本。` +
      `请构建 page-agent 或将 dist 文件复制到 resources/ 目录。`,
  );
}

/**
 * 生成在 webview 中调用 PageController 方法的 JS 代码
 * @param method - PageController 方法名（如 clickElement, getBrowserState）
 * @param argsJson - 参数的 JSON 字符串
 * @returns 可执行的 JS 代码字符串
 */
function buildCallScript(method: string, argsJson: string): string {
  return `(async () => {
    if (typeof window.__PC__?.${method} !== 'function') {
      return JSON.stringify({ success: false, error: 'PageController 未就绪或方法不存在: ${method}' });
    }
    try {
      const result = await window.__PC__.${method}(${argsJson});
      return JSON.stringify(result);
    } catch (err) {
      return JSON.stringify({ success: false, error: err instanceof Error ? err.message : String(err) });
    }
  })()`;
}

/**
 * 校验 webview 内 window.__PC__ 是否仍然存活
 * 页面全量导航（did-navigate）会销毁注入的实例，但 webContentsId 不变，
 * 缓存仍会命中，因此每次注入前需校验实例存活状态
 * @param webContentsId webContents id
 * @returns true 表示实例存活，false 表示已失效或不可达
 */
async function isPageControllerAlive(webContentsId: number): Promise<boolean> {
  // info 取 webContents，销毁或不可达直接判定失效
  const wc = findWebContentsById(webContentsId);
  if (!wc || wc.isDestroyed()) {
    return false;
  }
  try {
    // info 探测 window.__PC__ 是否仍为对象（导航后会被回收为 undefined）
    return await wc.executeJavaScript(
      `typeof window.__PC__ === 'object' && window.__PC__ !== null`,
      false,
    );
  } catch {
    // info 执行异常（导航中/上下文未就绪）视为失效，触发重注入
    return false;
  }
}

/**
 * 注入 PageController IIFE 到指定的 webContents
 * 每个 webContents 仅注入一次（按 id 去重），并通过存活校验实现自愈：
 * 页面导航导致 window.__PC__ 失效时，自动清除缓存并重新注入
 */
export async function injectPageController(
  webContentsId: number,
): Promise<void> {
  // info 缓存命中时校验实例是否仍然存活（导航会销毁注入的实例）
  if (injectedWebContents.has(webContentsId)) {
    const alive = await isPageControllerAlive(webContentsId);
    if (alive) {
      return;
    }
    // info 实例已失效（页面导航后 DOM 重置），清除缓存以触发重新注入
    injectedWebContents.delete(webContentsId);
    aiLogger.info(
      `${LOG_PREFIX} injectPageController: window.__PC__ 已失效（可能因页面导航），将重新注入 webContents ${webContentsId}`,
    );
  }

  try {
    const script = getIifeScript();
    aiLogger.info(
      `${LOG_PREFIX} injectPageController: injecting IIFE into webContents ${webContentsId}`,
    );
    // info 注入 IIFE 并创建全局 __PC__ 实例
    await new Promise<void>((resolve, reject) => {
      const wc = findWebContentsById(webContentsId);
      if (!wc || wc.isDestroyed()) {
        reject(new Error(`webContents ${webContentsId} 不可用`));
        return;
      }
      wc.executeJavaScript(
        `${script}; window.__PC__ = new (window.PageController.PageController)({ viewportExpansion: 400 });`,
        false,
      )
        .then(() => resolve())
        .catch(reject);
    });
    // info 注入后执行 DOM 扫描（方案三）：弥补 executeJavaScript 下 getEventListeners 不可用
    // info 导致 isInteractiveElement 漏检 addEventListener 绑定的交互元素
    try {
      const wc = findWebContentsById(webContentsId);
      if (wc && !wc.isDestroyed()) {
        await wc.executeJavaScript(`
(function(){
  if(window.__pcPostInjectionScanDone)return;
  window.__pcPostInjectionScanDone=true;
  var all=document.querySelectorAll('*');
  for(var i=0;i<all.length;i++){
    var el=all[i];
    if(el.__hasClickHandler)continue;
    // cursor:pointer
    if(window.getComputedStyle(el).cursor==='pointer'){el.__hasClickHandler=true;continue}
    // draggable
    if(el.draggable){el.__hasClickHandler=true;continue}
    // interactive aria role
    var role=el.getAttribute('role');
    if(role&&['button','link','tab','option','gridcell','row','treeitem','menuitem','checkbox','radio','switch','combobox','listbox','searchbox','slider','spinbutton','scrollbar'].indexOf(role.toLowerCase())>=0){el.__hasClickHandler=true;continue}
    // tabindex>=0
    var ti=el.getAttribute('tabindex');
    if(ti&&!isNaN(parseInt(ti,10))&&parseInt(ti,10)>=0){el.__hasClickHandler=true;continue}
    // onclick/onmousedown attributes (inline handlers)
    if(el.hasAttribute('onclick')||el.hasAttribute('onmousedown')||el.hasAttribute('onmouseup')){el.__hasClickHandler=true;continue}
    // interactive tags
    var tag=el.tagName.toLowerCase();
    if(['button','a','input','select','textarea','details','summary'].indexOf(tag)>=0){el.__hasClickHandler=true;continue}
    // container-based: elements inside role grid/listbox/tablist/radiogroup
    var parent=el.parentElement;
    while(parent){
      var prole=parent.getAttribute('role');
      if(prole&&['grid','listbox','tablist','radiogroup','menu','menubar','tree','list','rowgroup','select'].indexOf(prole.toLowerCase())>=0){el.__hasClickHandler=true;break}
      parent=parent.parentElement;
    }
  }
})();
`, false);
        aiLogger.info(
          `${LOG_PREFIX} injectPageController: 注入后 DOM 扫描完成 webContents ${webContentsId}`,
        );
      }
    } catch (scanError) {
      // info DOM 扫描失败不阻塞主流程（降级为仅靠 isInteractiveElement 原生检测）
      aiLogger.warn(
        `${LOG_PREFIX} injectPageController: 注入后 DOM 扫描失败，降级运行 webContents ${webContentsId}:`,
        scanError,
      );
    }
    injectedWebContents.add(webContentsId);
    aiLogger.info(
      `${LOG_PREFIX} injectPageController: 注入成功 webContents ${webContentsId}`,
    );
  } catch (err) {
    aiLogger.error(
      `${LOG_PREFIX} injectPageController: 注入失败 webContents ${webContentsId}: ${err}`,
    );
    throw err;
  }
}

/**
 * 检查 webContents 是否已注入 PageController
 */
export function isPageControllerInjected(webContentsId: number): boolean {
  return injectedWebContents.has(webContentsId);
}

/**
 * 移除已注入的记录（webContents 销毁时调用）
 */
export function removeInjectedPageController(webContentsId: number): void {
  injectedWebContents.delete(webContentsId);
}

/**
 * 查找指定 id 的 WebContents
 */
function findWebContentsById(
  webContentsId: number,
): import('electron').WebContents | null {
  try {
    return webContents.fromId(webContentsId) ?? null;
  } catch {
    return null;
  }
}

/**
 * 获取 webContents 并确保 PageController 已注入
 */
function ensureWebContents(
  webContentsId: number,
): import('electron').WebContents {
  const wc = findWebContentsById(webContentsId);
  if (!wc || wc.isDestroyed()) {
    throw new Error(`webContents ${webContentsId} 不可用`);
  }
  return wc;
}

// ===== 页面操作 API（供工具调用） =====

/**
 * 获取浏览器状态（替代 perceivePage IPC）
 * 返回 BrowserState: { url, title, header, content, footer }
 * 注意：getBrowserState() 内部已调用 updateTree()，无需外部预先调用
 */
export async function getBrowserState(webContentsId: number): Promise<
  | {
      url: string;
      title: string;
      header: string;
      content: string;
      footer: string;
    }
  | { success: false; error: string }
> {
  const wc = ensureWebContents(webContentsId);
  // info 直接调用 getBrowserState（内部会自动调用 updateTree 刷新 DOM）
  const script = buildCallScript('getBrowserState', '');

  const resultStr = await wc.executeJavaScript(script, false);
  const result = JSON.parse(resultStr);
  return result;
}

/**
 * 点击元素
 */
export async function clickElement(
  webContentsId: number,
  index: number,
): Promise<{ success: boolean; message: string }> {
  const wc = ensureWebContents(webContentsId);
  const script = buildCallScript('clickElement', JSON.stringify(index));
  const resultStr = await wc.executeJavaScript(script, false);
  return JSON.parse(resultStr);
}

/**
 * 提取页面完整正文文本（对齐 page-agent getPageInfo 的文本提取能力）
 * 通过 cloneNode + 过滤 style/script 实现，不走 IPC/renderer，直接从 main process 调用
 * @param webContentsId webContents id
 * @param maxLength 最大字符数，默认 10000
 * @param focusArea 可选 CSS 选择器，仅提取该区域内的文本
 * @returns 页面正文文本
 */
export async function getFullPageText(
  webContentsId: number,
  maxLength: number = 10000,
  focusArea?: string,
): Promise<string> {
  const wc = ensureWebContents(webContentsId);
  const rootSelector = focusArea
    ? "doc.querySelector('" + focusArea.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "') || doc.body"
    : 'doc.body';
  const script = `
(async () => {
  try {
    var doc = document.cloneNode(true);
    var removeTags = ['script', 'style', 'noscript', 'svg', 'canvas', 'iframe'];
    removeTags.forEach(function(tag) {
      var els = doc.querySelectorAll(tag);
      for (var i = els.length - 1; i >= 0; i--) { els[i].remove(); }
    });
    var root = ${rootSelector};
    var text = root ? root.innerText || '' : '';
    return text.substring(0, ${maxLength});
  } catch(e) { return '页面正文提取失败: ' + e.message; }
})()`;
  return wc.executeJavaScript(script, false);
}

/**
 * 输入文本
 */
export async function inputText(
  webContentsId: number,
  index: number,
  text: string,
): Promise<{ success: boolean; message: string }> {
  const wc = ensureWebContents(webContentsId);
  const script = buildCallScript(
    'inputText',
    `${JSON.stringify(index)}, ${JSON.stringify(text)}`,
  );
  const resultStr = await wc.executeJavaScript(script, false);
  return JSON.parse(resultStr);
}

/**
 * 滚动页面
 * 注意：PageController.scroll 要求 { down: boolean, numPages: number }，
 * 此处填充默认值避免 NaN（对齐 page-agent 原生工具 schema 的默认值）
 */
export async function scroll(
  webContentsId: number,
  options: {
    down?: boolean;
    numPages?: number;
    pixels?: number;
    index?: number;
  },
): Promise<{ success: boolean; message: string }> {
  const wc = ensureWebContents(webContentsId);
  // info 填充默认值（对齐 page-agent 原生工具：down=true, numPages=0.1）
  const merged = {
    down: options.down ?? true,
    numPages: options.numPages ?? 0.1,
    ...(options.pixels !== undefined ? { pixels: options.pixels } : {}),
    ...(options.index !== undefined ? { index: options.index } : {}),
  };
  const script = buildCallScript('scroll', JSON.stringify(merged));
  const resultStr = await wc.executeJavaScript(script, false);
  return JSON.parse(resultStr);
}

/**
 * 选择下拉框选项
 */
export async function selectOption(
  webContentsId: number,
  index: number,
  optionText: string,
): Promise<{ success: boolean; message: string }> {
  const wc = ensureWebContents(webContentsId);
  const script = buildCallScript(
    'selectOption',
    `${JSON.stringify(index)}, ${JSON.stringify(optionText)}`,
  );
  const resultStr = await wc.executeJavaScript(script, false);
  return JSON.parse(resultStr);
}

/**
 * 横向滚动
 * 注意：PageController.scrollHorizontally 期望 { right, pixels, index }
 */
export async function scrollHorizontally(
  webContentsId: number,
  options: { right: boolean; pixels: number; index?: number },
): Promise<{ success: boolean; message: string }> {
  const wc = ensureWebContents(webContentsId);
  const script = buildCallScript('scrollHorizontally', JSON.stringify(options));
  const resultStr = await wc.executeJavaScript(script, false);
  return JSON.parse(resultStr);
}

/**
 * 执行 JS 脚本
 */
export async function executeJavascript(
  webContentsId: number,
  script: string,
): Promise<{ success: boolean; message: string }> {
  const wc = ensureWebContents(webContentsId);
  const callScript = buildCallScript(
    'executeJavascript',
    JSON.stringify(script),
  );
  const resultStr = await wc.executeJavaScript(callScript, false);
  return JSON.parse(resultStr);
}

/**
 * 悬停元素（触发 hover 事件，用于展开下拉菜单、显示提示等）
 * 对齐 page-agent PageController.hoverElement(index)
 */
export async function hoverElement(
  webContentsId: number,
  index: number,
): Promise<{ success: boolean; message: string }> {
  // info 取 webContents 并构造调用脚本
  const wc = ensureWebContents(webContentsId);
  const script = buildCallScript('hoverElement', JSON.stringify(index));
  const resultStr = await wc.executeJavaScript(script, false);
  return JSON.parse(resultStr);
}

/**
 * 按键操作（Enter/Escape/Tab/ArrowDown 等）
 * index 可选：不传时针对当前焦点元素，PageController 内部处理无焦点的情况
 * 对齐 page-agent PageController.pressKey(key, index?)
 */
export async function pressKey(
  webContentsId: number,
  key: string,
  index?: number,
): Promise<{ success: boolean; message: string }> {
  // info 取 webContents
  const wc = ensureWebContents(webContentsId);
  // info 无 index 时仅传 key，PageController 内部使用 document.activeElement
  const argsJson =
    index !== undefined
      ? `${JSON.stringify(key)}, ${JSON.stringify(index)}`
      : JSON.stringify(key);
  const script = buildCallScript('pressKey', argsJson);
  const resultStr = await wc.executeJavaScript(script, false);
  return JSON.parse(resultStr);
}

/**
 * 元素详情（对齐 page-agent getElementDetail 返回结构）
 */
export interface ElementDetail {
  // info 标签名
  tagName: string;
  // info 外层 HTML（截断 2000 字符）
  outerHTML: string;
  // info 内联文本（截断 1000 字符）
  innerText: string;
  // info 属性键值集合
  attributes: Record<string, string>;
  // info 关键计算样式（display/visibility/opacity/position/pointer-events/z-index）
  computedStyles: Record<string, string>;
  // info 边界矩形（视口坐标 + 文档坐标）
  boundingRect: {
    x: number;
    y: number;
    width: number;
    height: number;
    docX: number;
    docY: number;
  };
}

/**
 * 获取元素详细信息（outerHTML/innerText/属性/计算样式/边界矩形）
 * 返回携带 detail 字段（成功时）
 * 对齐 page-agent PageController.getElementDetail(index)
 */
export async function getElementDetail(
  webContentsId: number,
  index: number,
): Promise<{
  success: boolean;
  message: string;
  detail?: ElementDetail;
}> {
  // info 取 webContents 并构造调用脚本
  const wc = ensureWebContents(webContentsId);
  const script = buildCallScript('getElementDetail', JSON.stringify(index));
  const resultStr = await wc.executeJavaScript(script, false);
  return JSON.parse(resultStr);
}
