/**
 * dshLocaleBridge — 宿主界面语言 → dsh 插件 locale 解析的桥（渲染层）。
 *
 * 官方 dsh-client-locale 按「当前界面语言」解析插件文案；宿主把 I18nProvider 的
 * 语言状态同步到这里，插件经 ctx.locale.bind 取得的 t() 每次调用按最新语言取值，
 * 切换语言后无需重新激活插件即可重译。
 */

/** 宿主当前界面语言（默认中文，与 I18nProvider 初始值一致） */
let hostLocale = 'zh';

/**
 * 同步宿主当前界面语言（'zh-CN' / 'en-US' 归一为语言码）
 *
 * @param locale 宿主语言标识
 */
export function setDshHostLocale(locale: string): void {
  const normalized = typeof locale === 'string' ? locale.trim().toLowerCase() : '';
  if (!normalized) {
    return;
  }
  hostLocale = normalized.startsWith('en')
    ? 'en'
    : normalized.startsWith('zh')
      ? 'zh'
      : normalized;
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
 * 语言包取值顺序：宿主当前语言优先，其后 zh / en 兜底
 *
 * @returns 去重后的语言键顺序
 */
export function dshLocaleLookupOrder(): string[] {
  return [...new Set([hostLocale, 'zh', 'en'])];
}
