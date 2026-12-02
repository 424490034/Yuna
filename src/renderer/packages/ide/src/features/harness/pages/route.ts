// Harness 一级页面路由：首页（对话 + 态势栏）与控制台（全部诊断页）

/** 控制台诊断页键（左侧诊断栏顺序） */
export const CONSOLE_PAGES = [
  'overview',
  'source',
  'trigger',
  'eval',
  'execution',
  'watchdog',
] as const;

/** 控制台诊断页类型 */
export type ConsolePage = (typeof CONSOLE_PAGES)[number];

/** 设置页键（控制台「配置」分组） */
export const SETTINGS_PAGE = 'settings' as const;

/** 设置页类型 */
export type SettingsPage = typeof SETTINGS_PAGE;

/** 页面键全集（诊断六页 + 设置） */
export type HarnessPage = ConsolePage | SettingsPage;

/** 一级页面键：首页与控制台 */
export type HarnessView = 'home' | 'console';

/** 路由状态：一级页面 + 控制台内的当前页 */
export interface HarnessRoute {
  /** 一级页面 */
  view: HarnessView;
  /** 控制台当前页（首页时保留以便返回） */
  page: HarnessPage;
}

/** 页面元信息：标题与一句话职责 */
export interface HarnessPageMeta {
  /** 页面标题 */
  title: string;
  /** 一句话职责（页头副标题） */
  hint: string;
}

/** 六页 + 设置的标题与职责（与面板信息架构一致） */
export const HARNESS_PAGE_META: Record<HarnessPage, HarnessPageMeta> = {
  overview: { title: '概览', hint: '现在需要我做什么' },
  source: { title: '来源', hint: '每个来源是否在正常工作' },
  trigger: { title: '触发', hint: '环境里有什么事件、去了哪里' },
  eval: { title: '评估', hint: '系统是怎么判的、为什么' },
  execution: { title: '执行', hint: '工作推进到哪、要不要人' },
  watchdog: { title: '值守', hint: '自动介入做了什么、停在什么级别' },
  settings: { title: '设置', hint: '规则、来源、执行、提示词' },
};

/** 控制台默认落在概览页 */
export const DEFAULT_ROUTE: HarnessRoute = { view: 'home', page: 'overview' };

/** 路由记忆键（sessionStorage，刷新后停留在原页） */
const ROUTE_STORAGE_KEY = 'yuna:harness-route-v1';

/** 判定是否为合法控制台页键 */
export function isHarnessPage(value: unknown): value is HarnessPage {
  return (
    value === SETTINGS_PAGE ||
    (typeof value === 'string' && (CONSOLE_PAGES as readonly string[]).includes(value))
  );
}

/** 读取会话内记忆的路由（非法或缺失回落默认首页） */
export function readStoredRoute(): HarnessRoute {
  try {
    const raw = sessionStorage.getItem(ROUTE_STORAGE_KEY);
    if (!raw) {
      return DEFAULT_ROUTE;
    }
    const parsed = JSON.parse(raw) as Partial<HarnessRoute>;
    return {
      view: parsed.view === 'console' ? 'console' : 'home',
      page: isHarnessPage(parsed.page) ? parsed.page : DEFAULT_ROUTE.page,
    };
  } catch {
    return DEFAULT_ROUTE;
  }
}

/** 写入会话内路由记忆（失败静默，不阻断交互） */
export function persistRoute(route: HarnessRoute): void {
  try {
    sessionStorage.setItem(ROUTE_STORAGE_KEY, JSON.stringify(route));
  } catch {
    /* ignore */
  }
}
