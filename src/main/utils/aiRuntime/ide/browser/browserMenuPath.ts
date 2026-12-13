// info 菜单路径：读取元素在页面菜单/标题/命名区域中的层级路径，并逐级点选隐藏菜单项
// info 页内扫描函数自包含、可序列化，供页面世界执行；点选复用扫描产出的 data 标记定位

import type { Page } from 'playwright-core';

import type {
  HiddenMenuItem,
  MenuClickOptions,
  MenuOpener,
  MenuScan,
  MenuScanOptions,
} from './browserMenuPathTypes';

export type {
  HiddenMenuItem,
  MenuClickOptions,
  MenuOpener,
  MenuScan,
  MenuScanOptions,
} from './browserMenuPathTypes';

/** 标记隐藏菜单项（hN）与展开它们的菜单项（tN）的属性 */
export const MENU_TAG_ATTRIBUTE = 'data-yuna-act';

/** 单次扫描最多列出的隐藏菜单项 */
export const HIDDEN_MENU_ITEMS = 200;

/** DOM 元素最小表面（页内脚本仅用这些） */
interface PageNode {
  readonly tagName: string;
  readonly id: string;
  readonly textContent: string | null;
  readonly parentElement: PageNode | null;
  readonly previousElementSibling: PageNode | null;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  matches(selector: string): boolean;
  closest(selector: string): PageNode | null;
  contains(other: PageNode): boolean;
  querySelector(selector: string): PageNode | null;
  querySelectorAll(selector: string): Iterable<PageNode> & { readonly length: number };
  checkVisibility?(options: Record<string, boolean>): boolean;
}

/** 页内脚本：有 target 返回其层级路径；无则列出可由可见菜单项展开的隐藏菜单项 */
export function pageMenuScan(target: unknown, limit: number, attribute: string): MenuScan {
  const start = target as PageNode | null;
  const page = globalThis as unknown as {
    document: PageNode & { body: PageNode | null; getElementById(id: string): PageNode | null };
    CSS: { escape(value: string): string };
  };
  const doc = page.document;
  const TRIGGER =
    'a[href],a[onclick],button,summary,[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio],[role=button],[role=link],[role=tab],[aria-haspopup]:not([aria-haspopup=false]),[aria-expanded]';
  const HEADING = 'h1,h2,h3,h4,h5,h6,[role=heading]';
  const REGION =
    'nav,aside,section,form,dialog,[role=navigation],[role=region],[role=menu],[role=menubar],[role=dialog],[role=complementary],[role=tablist],[role=group]';
  const ITEM =
    'a[href],a[onclick],button,[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio],[role=link],[role=button]';
  const SAFE_CLICK = 'button,summary,[aria-expanded],[aria-haspopup]:not([aria-haspopup=false])';
  const clip = (value: string): string => (value.length <= 80 ? value : `${value.slice(0, 79).trimEnd()}…`);
  const textOf = (node: PageNode): string => (node.textContent ?? '').replace(/\s+/g, ' ').trim();
  const nameOf = (node: PageNode, own: boolean): string => {
    const label = node.getAttribute('aria-label')?.trim();
    if (label) return clip(label);
    const labelledBy = node.getAttribute('aria-labelledby');
    if (labelledBy) {
      const parts: string[] = [];
      for (const id of labelledBy.split(/\s+/)) {
        const labeller = id ? doc.getElementById(id) : null;
        const text = labeller ? textOf(labeller) : '';
        if (text) parts.push(text);
      }
      if (parts.length > 0) return clip(parts.join(' '));
    }
    if (!own) return '';
    return clip(textOf(node) || (node.getAttribute('title') ?? '').trim());
  };
  const shown = (node: PageNode): boolean =>
    node.checkVisibility?.({ visibilityProperty: true, checkVisibilityCSS: true }) ?? true;
  const hidden = (node: PageNode): boolean => !shown(node) || node.closest('[aria-hidden="true"]') !== null;
  const opensMenu = (node: PageNode): boolean =>
    node.matches(SAFE_CLICK) ||
    !node.matches('a[href]') ||
    /^\s*(?:#|javascript:|$)/i.test(node.getAttribute('href') ?? '');
  interface Level {
    node: PageNode;
    text: string;
    opener: boolean;
  }
  const openerOf = (branch: PageNode, holder: PageNode, element: PageNode): Level | undefined => {
    if (branch.matches(TRIGGER)) return undefined;
    const level = (node: PageNode, opener: boolean): Level | undefined => {
      const text = nameOf(node, true);
      return text ? { node, text, opener } : undefined;
    };
    if (branch.id) {
      const control = doc.querySelector(`[aria-controls~="${page.CSS.escape(branch.id)}"]`);
      if (control && !control.contains(element)) return level(control, true);
    }
    if (branch.matches('li,[role=listitem]')) return undefined;
    const inItem = holder.matches('li,[role=menuitem],[role=none],[role=presentation]');
    let sibling = branch.previousElementSibling;
    for (let step = 0; sibling && step < 3; step++, sibling = sibling.previousElementSibling) {
      if (sibling.matches(HEADING)) return level(sibling, false);
      if (sibling.matches(TRIGGER)) return level(sibling, true);
      if (inItem) {
        const triggers = sibling.querySelectorAll(TRIGGER).length;
        const trigger = triggers === 1 ? sibling.querySelector(TRIGGER) : null;
        if (trigger) return level(trigger, true);
        if (triggers === 0) {
          const heading = sibling.querySelector(HEADING);
          if (heading) return level(heading, false);
          if (textOf(sibling)) return level(sibling, true);
        }
      }
      if (textOf(sibling)) return undefined;
    }
    return undefined;
  };
  const ancestry = (element: PageNode): Level[] => {
    const levels: Level[] = [];
    let branch = element;
    for (let holder = element.parentElement; holder && holder !== doc.body; holder = holder.parentElement) {
      const opener = branch === element ? undefined : openerOf(branch, holder, element);
      if (opener && levels.at(-1)?.text !== opener.text) levels.push(opener);
      if (holder.matches(REGION)) {
        const text = nameOf(holder, false);
        if (text && levels.at(-1)?.text !== text) levels.push({ node: holder, text, opener: false });
      }
      branch = holder;
    }
    return levels.reverse();
  };
  if (start) return { path: ancestry(start).map(level => level.text), items: [] };

  for (const tagged of doc.querySelectorAll(`[${attribute}]`)) tagged.removeAttribute(attribute);
  const items: HiddenMenuItem[] = [];
  const openerTags = new Map<PageNode, string>();
  for (const node of doc.body?.querySelectorAll(ITEM) ?? []) {
    if (items.length >= limit) break;
    if (!hidden(node)) continue;
    const label = nameOf(node, true);
    if (!label) continue;
    const levels = ancestry(node);
    const openers = levels.filter(level => level.opener);
    if (openers.length === 0 || hidden(openers[0]!.node)) continue;
    const tag = `h${items.length + 1}`;
    node.setAttribute(attribute, tag);
    const reveal: MenuOpener[] = openers.map(level => {
      let openerTag = openerTags.get(level.node);
      if (!openerTag) {
        openerTag = `t${openerTags.size + 1}`;
        openerTags.set(level.node, openerTag);
        level.node.setAttribute(attribute, openerTag);
      }
      return { tag: openerTag, label: level.text, click: opensMenu(level.node) };
    });
    const role =
      node.getAttribute('role') ??
      (node.tagName === 'A' ? 'link' : node.tagName === 'BUTTON' ? 'button' : 'generic');
    const href = node.getAttribute('href');
    items.push({
      tag,
      role,
      label,
      ...(href === null ? {} : { url: href }),
      path: levels.map(level => level.text),
      reveal,
    });
  }
  return { path: [], items };
}

/** 把页内扫描结果归一成 MenuScan（异常结构按空结果处理） */
function normalizeScan(value: unknown): MenuScan {
  if (!value || typeof value !== 'object') {
    return { path: [], items: [] };
  }
  const record = value as { path?: unknown; items?: unknown };
  const path = Array.isArray(record.path) ? (record.path as string[]) : [];
  const items = Array.isArray(record.items) ? (record.items as HiddenMenuItem[]) : [];
  return { path, items };
}

/** 读取菜单路径：指定选择器读其层级路径，缺省列出页面隐藏菜单项 */
export async function scanMenuPath(page: Page, options: MenuScanOptions = {}): Promise<MenuScan> {
  const target =
    options.selector === undefined
      ? 'null'
      : `document.querySelector(${JSON.stringify(options.selector)})`;
  const expression = `((${pageMenuScan.toString()})(${target}, ${HIDDEN_MENU_ITEMS}, ${JSON.stringify(MENU_TAG_ATTRIBUTE)}))`;
  return normalizeScan(await page.evaluate(expression));
}

/** 按 tag 或层级路径挑选隐藏菜单项 */
export function pickMenuItem(
  items: HiddenMenuItem[],
  options: Pick<MenuClickOptions, 'tag' | 'path'>,
): HiddenMenuItem | undefined {
  if (options.tag) {
    return items.find((item) => item.tag === options.tag);
  }
  const wanted = options.path ?? [];
  if (wanted.length === 0) {
    return undefined;
  }
  const joined = wanted.join('\u0000');
  return (
    items.find((item) => item.path.join('\u0000') === joined) ??
    items.find((item) => item.label === wanted[wanted.length - 1])
  );
}

/**
 * 逐级展开并点击隐藏菜单项：先按展开项依次悬停/点击，再点击目标项。
 * 未命中目标返回 null；命中返回被点击的菜单项。
 */
export async function clickMenuPath(
  page: Page,
  options: MenuClickOptions,
): Promise<HiddenMenuItem | null> {
  const scan = await scanMenuPath(page);
  const item = pickMenuItem(scan.items, options);
  if (!item) {
    return null;
  }
  const timeout = options.timeoutMs ?? 10_000;
  for (const opener of item.reveal) {
    const locator = page.locator(`[${MENU_TAG_ATTRIBUTE}="${opener.tag}"]`);
    if (opener.click) {
      await locator.click({ timeout });
    } else {
      await locator.hover({ timeout });
    }
  }
  await page.locator(`[${MENU_TAG_ATTRIBUTE}="${item.tag}"]`).click({ timeout });
  return item;
}
