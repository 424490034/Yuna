/**
 * @jest-environment jsdom
 */
// info 浮层标签图标：工作时替换页面图标，结束或 CSP 拒绝时还原

import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

/** 图标切换器接口 */
interface FaviconSwitcher {
  set(on: boolean): void;
  dispose(): void;
  markHref: string;
}

/** 图标模块接口 */
interface FaviconApi {
  MARK_PATH: string;
  markHref(): string;
  create(options?: { document?: Document; window?: Window; location?: Location }): FaviconSwitcher;
}

/** 在隔离上下文加载 favicon.js 并返回模块 */
function loadFavicon(): FaviconApi {
  const file = path.join(__dirname, '..', 'overlay', 'favicon.js');
  const code = readFileSync(file, 'utf8');
  const context: Record<string, unknown> = { console, URL, encodeURIComponent };
  context.globalThis = context;
  context.self = context;
  vm.createContext(context);
  vm.runInContext(code, context, { filename: file });
  const relay = context.YunaRelay as { overlay: { favicon: FaviconApi } };
  return relay.overlay.favicon;
}

/** 创建并挂载一个页面图标链接 */
function addIconLink(href: string, rel = 'icon'): HTMLLinkElement {
  const link = document.createElement('link');
  link.setAttribute('rel', rel);
  link.setAttribute('href', href);
  document.head.appendChild(link);
  return link;
}

/** 派发一次 CSP 拒绝 data 图片的事件 */
function dispatchCspViolation(): void {
  const event = new Event('securitypolicyviolation');
  Object.defineProperty(event, 'effectiveDirective', { value: 'img-src' });
  Object.defineProperty(event, 'blockedURI', { value: 'data' });
  document.dispatchEvent(event);
}

describe('浮层标签图标', () => {
  const favicon = loadFavicon();
  const options = { document, window, location };

  beforeEach(() => {
    document.head.innerHTML = '';
  });

  it('标记地址为 data SVG 并包含品牌路径', () => {
    const href = favicon.markHref();
    expect(href.startsWith('data:image/svg+xml,')).toBe(true);
    expect(decodeURIComponent(href)).toContain(favicon.MARK_PATH);
  });

  it('工作时替换现有图标，结束后还原原地址', () => {
    const link = addIconLink('/assets/favicon.ico');
    const switcher = favicon.create(options);
    switcher.set(true);
    expect(link.getAttribute('href')).toBe(favicon.markHref());
    switcher.set(false);
    expect(link.getAttribute('href')).toBe('/assets/favicon.ico');
    switcher.dispose();
  });

  it('页面未声明图标时补一个，结束后移除', () => {
    const switcher = favicon.create(options);
    switcher.set(true);
    const added = document.head.querySelector('link[rel="icon"]');
    expect(added).not.toBeNull();
    expect(added?.getAttribute('href')).toBe(favicon.markHref());
    switcher.set(false);
    expect(document.head.querySelector('link[rel="icon"]')).toBeNull();
    switcher.dispose();
  });

  it('重复设置同一状态不会重复改写', () => {
    addIconLink('/a.ico');
    const switcher = favicon.create(options);
    switcher.set(true);
    switcher.set(true);
    expect(document.head.querySelectorAll('link[rel="icon"]')).toHaveLength(1);
    expect(document.head.querySelector('link[rel="icon"]')?.getAttribute('href')).toBe(favicon.markHref());
    switcher.dispose();
  });

  it('页面拒绝 data 图标时停止替换并还原', () => {
    const link = addIconLink('/original.ico');
    const switcher = favicon.create(options);
    switcher.set(true);
    expect(link.getAttribute('href')).toBe(favicon.markHref());
    dispatchCspViolation();
    expect(link.getAttribute('href')).toBe('/original.ico');
    switcher.dispose();
  });

  it('释放后还原图标', () => {
    const link = addIconLink('/page.ico');
    const switcher = favicon.create(options);
    switcher.set(true);
    switcher.dispose();
    expect(link.getAttribute('href')).toBe('/page.ico');
  });
});
