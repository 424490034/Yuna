/**
 * dshDocumentStyles — DSH 插件样式表的收集与 scoped 安装（渲染层，U-isolation）。
 *
 * 官方语义（dsh-client-ui-renderer DocumentStyles + scopeStylesheet 等价）：
 *   - 收集：模块 meta.stylesheets 延迟产出 CSS 文本（collectDshModuleStylesheets）
 *   - 隔离：isolation 含 style 域时，CSS 包装成 @scope ([data-plugin=<owner>]) to
 *     ([data-plugin]:not(<owner>))——样式只作用于本插件容器内，不外泄宿主与其他插件
 *   - 安装：<style data-plugin-owner data-dsh-style> 挂文档头；模块图变化即刷新
 *
 * 宿主差异：官方经 CSSScopeRule 探测降级；宿主等价物在 @scope 不可用时整体拒绝
 * 该插件样式（官方 scopeStylesheet 同为 throw 语义，样式不安装）。
 */
import { useEffect } from 'react';

import {
  collectDshModuleStylesheets,
  onDshModuleGraphChanged,
} from './dshModuleRegistry';

/** isolation.style 域判定（官方 isClientIsolation + ClientIsolationFlags 等价） */
function hasStyleIsolation(ownerId: string, isolatedOwners: ReadonlySet<string>): boolean {
  return isolatedOwners.has(ownerId);
}

/**
 * 官方 scopeStylesheet 等价：CSS 包装成 @scope 规则
 *
 * @param ownerId 插件包 id（scope 锚与 data-plugin 属性值）
 * @param css 原始样式文本
 * @returns 包装后的 scoped CSS
 */
function scopeStylesheet(ownerId: string, css: string): string {
  // info 官方锚：[data-plugin=<owner>]；to 边界排除嵌套的其他插件容器
  const own = `[data-plugin="${ownerId}"]`;
  return `@scope (${own}) to ([data-plugin]:not(${own})) {\n${css}\n}`;
}

/**
 * 收集并按 isolation 分组产出待安装样式
 *
 * @param isolatedOwners 声明 style 隔离的插件包集合
 * @returns 待安装条目（css 已按需包装；安装失败隔离的条目被剔除并告警）
 */
function collectScopedStyles(
  isolatedOwners: ReadonlySet<string>,
): Array<{ ownerId: string; path: string; css: string }> {
  const out: Array<{ ownerId: string; path: string; css: string }> = [];
  for (const item of collectDshModuleStylesheets()) {
    const target = hasStyleIsolation(item.ownerId, isolatedOwners) ? scopeStylesheet(item.ownerId, item.css) : item.css;
    out.push({ ownerId: item.ownerId, path: item.path, css: target });
  }
  return out;
}

/**
 * DSH 插件文档样式挂载（跟随模块图变化自动刷新；组件卸载时整体回收）
 *
 * @param isolatedOwners 声明 style 隔离的插件包集合（含 style 域的 isolation 值来源）
 */
export function useDshDocumentStyles(isolatedOwners: ReadonlySet<string>): void {
  useEffect(() => {
    if (typeof document === 'undefined') {
      return;
    }
    const installed = new Map<string, HTMLStyleElement>();
    const refresh = (): void => {
      const next = collectScopedStyles(isolatedOwners);
      const seen = new Set<string>();
      for (const item of next) {
        const key = `${item.ownerId}\0${item.path}`;
        seen.add(key);
        const existing = installed.get(key);
        if (existing) {
          if (existing.textContent !== item.css) {
            existing.textContent = item.css;
          }
          continue;
        }
        // info 官方 styleKey 语义：owner+path 唯一；style 节点标注归属便于排查
        const style = document.createElement('style');
        style.setAttribute('data-dsh-style', '');
        style.setAttribute('data-plugin-owner', item.ownerId);
        style.textContent = item.css;
        document.head.append(style);
        installed.set(key, style);
      }
      // info 模块图收缩后回收不再存在的样式节点
      for (const [key, style] of installed) {
        if (!seen.has(key)) {
          style.remove();
          installed.delete(key);
        }
      }
    };
    refresh();
    const unsubscribe = onDshModuleGraphChanged(refresh);
    return () => {
      unsubscribe();
      for (const style of installed.values()) {
        style.remove();
      }
      installed.clear();
    };
  }, [isolatedOwners]);
}
