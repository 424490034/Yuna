/**
 * dshLocaleBridge — 宿主界面语言 → dsh 插件 locale 解析的桥（渲染层）。
 *
 * 官方 dsh-client-locale 按「当前界面语言」解析插件文案；宿主把 I18nProvider 的
 * 语言状态同步到这里，插件经 ctx.locale.bind 取得的 t() 每次调用按最新语言取值，
 * 切换语言后无需重新激活插件即可重译。
 *
 * 官方契约面（dsh-client-locale/client）：
 *   - getSnapshot(): { active, revision }（revision 变更即文案重解析信号）
 *   - subscribe(listener): 退订函数
 *   - resolveText(LocalizedText): 直接解析 { en, zh, ... } 多语言对象
 * 语言切换与语言包增减都会推进 revision，会话面板等消费面据此重渲染。
 */

/** 宿主当前界面语言（默认中文，与 I18nProvider 初始值一致） */
let hostLocale = 'zh';

/** 语言快照修订号（语言切换 / 语言包增减时递增） */
let revision = 0;

/** 语言快照缓存（useSyncExternalStore 契约：稳定引用，变化才重建） */
let snapshotCache: { active: string; revision: number } = { active: hostLocale, revision };

/** 快照变更监听（插件文案消费面据此重渲染） */
const listeners = new Set<() => void>();

/** 广播一次快照变更（监听异常不阻断其余订阅者） */
function publish(): void {
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch (error) {
      console.warn('[dsh-locale] 快照变更监听抛错', error);
    }
  }
}

/**
 * 归一宿主语言标识（'zh-CN' / 'en-US' → 'zh' / 'en'）
 *
 * @param locale 宿主语言标识
 * @returns 归一化语言码；无法识别时返回空串
 */
function normalizeLocale(locale: string): string {
  const normalized = typeof locale === 'string' ? locale.trim().toLowerCase() : '';
  if (!normalized) {
    return '';
  }
  return normalized.startsWith('en')
    ? 'en'
    : normalized.startsWith('zh')
      ? 'zh'
      : normalized;
}

/**
 * 同步宿主当前界面语言（'zh-CN' / 'en-US' 归一为语言码）
 *
 * @param locale 宿主语言标识
 */
export function setDshHostLocale(locale: string): void {
  const normalized = normalizeLocale(locale);
  if (!normalized || normalized === hostLocale) {
    return;
  }
  hostLocale = normalized;
  revision += 1;
  snapshotCache = { active: hostLocale, revision };
  publish();
}

/**
 * 读取宿主当前界面语言
 *
 * @returns 归一化语言码
 */
export function getDshHostLocale(): string {
  return hostLocale;
}

/**
 * 读取语言快照（官方 ctx.locale.getSnapshot 同形）
 *
 * @returns { active, revision }（稳定引用）
 */
export function getDshHostLocaleSnapshot(): { active: string; revision: number } {
  return snapshotCache;
}

/**
 * 订阅语言快照变更（官方 ctx.locale.subscribe 同形）
 *
 * @param listener 变更回调
 * @returns 退订函数
 */
export function subscribeDshHostLocale(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** 宿主界面语言切换执行器（I18nProvider 挂载时登记，插件 locale.setLocale 委托调用） */
let hostLocaleChangeHandler: ((locale: string) => boolean) | null = null;

/**
 * 登记宿主界面语言切换执行器（返回注销函数）
 *
 * @param handler 执行切换；成功返回 true，未知语言返回 false
 * @returns 注销函数
 */
export function registerDshHostLocaleChangeHandler(handler: (locale: string) => boolean): () => void {
  hostLocaleChangeHandler = handler;
  return () => {
    if (hostLocaleChangeHandler === handler) {
      hostLocaleChangeHandler = null;
    }
  };
}

/**
 * 请求宿主切换界面语言（插件 ctx.locale.setLocale 委托入口）
 *
 * @param locale 目标语言标识（zh-CN / en-US 等归一为 zh / en）
 * @returns 是否成功切换
 */
export function requestDshHostLocaleChange(locale: string): boolean {
  const normalized = normalizeLocale(locale);
  if (!normalized || !hostLocaleChangeHandler) {
    return false;
  }
  return hostLocaleChangeHandler(normalized);
}

/**
 * 推进一次语言修订号（插件语言包登记/注销时调用）
 *
 * 语言包变化同样影响插件文案解析结果，消费面（会话面板 activity 等）按 revision
 * 判断是否需要重建标签，故与语言切换共用同一个修订号。
 */
export function bumpDshLocaleRevision(): void {
  revision += 1;
  snapshotCache = { active: hostLocale, revision };
  publish();
}

/**
 * 语言包取值顺序：宿主当前语言优先，其后 zh / en 兜底
 *
 * @returns 去重后的语言键顺序
 */
export function dshLocaleLookupOrder(): string[] {
  return [...new Set([hostLocale, 'zh', 'en'])];
}

/**
 * 解析官方 LocalizedText（字符串原样返回；多语言对象按当前语言取，缺省回落英文）
 *
 * @param text 官方 LocalizedText（string 或 { en, zh, ... }）
 * @returns 解析后的文案；无法解析时回落空串
 */
export function resolveDshLocalizedText(text: unknown): string {
  if (typeof text === 'string') {
    return text;
  }
  if (!text || typeof text !== 'object' || Array.isArray(text)) {
    return '';
  }
  const record = text as Record<string, unknown>;
  for (const lang of dshLocaleLookupOrder()) {
    const value = record[lang]
      ?? record[Object.keys(record).find((candidate) => candidate.toLowerCase().startsWith(lang)) ?? ''];
    if (typeof value === 'string') {
      return value;
    }
  }
  for (const value of Object.values(record)) {
    if (typeof value === 'string') {
      return value;
    }
  }
  return '';
}

/** 测试用：重置语言快照与订阅 */
export function resetDshLocaleBridgeForTest(): void {
  hostLocale = 'zh';
  revision += 1;
  snapshotCache = { active: hostLocale, revision };
  listeners.clear();
}
