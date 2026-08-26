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

// info 把 aria-ref 展开为可查询的 CSS 选择器
// info @param ref aria-ref 值
// info @returns 形如 [aria-ref="..."] 的选择器
export function refToSelector(ref: string): string {
  return `[aria-ref="${ref.replace(/"/g, '\\"')}"]`;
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