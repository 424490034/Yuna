// info elementContext：元素上下文调度（对齐 VS Code elementContext 提取流程，零旧代码）
// info 定位：把视图内的元素定位参数（ref / selector）解析为面向 LLM 的紧凑元素上下文，
// info 含 htmlPath / outerHTML / 压缩 CSS / 尺寸位置 / 属性与可见性。跨 frame 的定位与提取
// info 委托给 edgeViewInspector 提供的元素解析器（调度 FrameInspector）。

import { EdgeElementContext } from './types';
import { EdgeElementResolverLike } from './edgeViewInspector';

// info 元素定位入参：ref（aria-ref）或 selector 二选一
export interface EdgeElementContextOptions {
  readonly ref?: string;
  readonly selector?: string;
}

// info 把 aria-ref 展开为 Playwright 选择器
// info 说明：ariaSnapshot({ ref: true }) 生成的 ref 由 Playwright 内置 aria-ref 选择器引擎解析，
// info 必须用引擎语法 aria-ref=<ref>（对齐 VS Code），而非 CSS 属性选择器——页面 DOM 上并无该属性，
// info 误用 [aria-ref="..."] 会导致 locator 定位不到元素而超时
// info @param ref aria-ref 值（来自快照，如 e36）
// info @returns 形如 aria-ref=e36 的选择器
export function refToSelector(ref: string): string {
  return `aria-ref=${ref}`;
}

// info 由祖先链构建 DOM 路径（对齐 VS Code htmlPath 表达：tag#id.class）
// info @param ancestors 祖先片段（含元素自身，自根向下）
// info @returns 以 '>' 连接的路径字符串
export function buildHtmlPath(
  ancestors: readonly { readonly tagName: string; readonly id?: string; readonly classNames?: string[] }[],
): string {
  return ancestors.map((ancestor) => {
    const id = ancestor.id ? `#${ancestor.id}` : '';
    const classes = ancestor.classNames?.length ? `.${ancestor.classNames.join('.')}` : '';
    return `${ancestor.tagName}${id}${classes}`;
  }).join('>');
}

// info 解析并组装元素上下文
// info @param resolver 元素解析器（edgeViewInspector 提供，跨 frame 路由）
// info @param viewId 目标视图 ID
// info @param options 定位参数（ref 或 selector）
// info @returns 元素上下文（含定位失败抛错）
export async function getElementContext(
  resolver: EdgeElementResolverLike,
  viewId: string,
  options: EdgeElementContextOptions,
): Promise<EdgeElementContext> {
  const selector = options.ref !== undefined ? refToSelector(options.ref) : options.selector;
  if (!selector) {
    throw new Error('getElementContext requires either ref or selector');
  }

  const resolved = await resolver.resolveElement(viewId, selector);
  if (!resolved) {
    throw new Error(`Element not found for selector "${selector}" in view ${viewId}`);
  }

  const data = await resolved.extract();
  const resolvedRef = options.ref ?? (data.attributes?.['aria-ref'] ?? '');

  return {
    ref: resolvedRef,
    htmlPath: buildHtmlPath(data.ancestors ?? []),
    outerHTML: data.outerHTML,
    css: data.computedStyle,
    bounds: {
      x: data.bounds.x,
      y: data.bounds.y,
      width: data.bounds.width,
      height: data.bounds.height,
    },
    attributes: data.attributes ?? {},
    hidden: !!data.hidden,
  };
}

// info 元素上下文到面向模型的纯文本（供 agentLoop 注入首轮观察）：
// info 输出 ref（页面工具用其定位操作）→ html 路径 → 位置 → 外 HTML → 压缩样式。
// info @param element getElementContext 产出的富元素上下文
// info @param maxOuterHTML 外 HTML 截断长度（默认 1200，避免观察超长）
// info @param maxCss 压缩样式截断长度（默认 3000，复杂元素样式可能撑爆观察文本）
// info @returns 供模型感知的紧凑元素描述字符串
export function formatElementContext(
  element: EdgeElementContext,
  maxOuterHTML = 1200,
  maxCss = 3000,
): string {
  const lines: string[] = [];
  lines.push(`引用 (ref)：${element.ref || '(无)'}`);
  lines.push(`HTML 路径：${element.htmlPath || '(无)'}`);
  lines.push(
    `位置：x=${element.bounds.x.toFixed(0)}, y=${element.bounds.y.toFixed(0)}, ` +
      `宽=${element.bounds.width.toFixed(0)}, 高=${element.bounds.height.toFixed(0)}`,
  );
  if (element.hidden) {
    lines.push('可见性：隐藏 (hidden)');
  }
  const outer = element.outerHTML?.trim();
  if (outer) {
    lines.push(`外 HTML：${outer.length > maxOuterHTML ? `${outer.slice(0, maxOuterHTML)}…(截断)` : outer}`);
  }
  const css = element.css?.trim();
  if (css) {
    lines.push(`样式：${css.length > maxCss ? `${css.slice(0, maxCss)}…(截断)` : css}`);
  }
  return lines.join('\n');
}