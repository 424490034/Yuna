// info Relay 标签页快照筛选：识别停在空白页的陈旧标签，供状态检查与回收决策使用
// info 本文件只做纯数据判断，不依赖 Electron / 网络，便于单独验证

/** Relay `/json/list` 返回的单条标签快照（仅取判断所需字段） */
export interface RelayTabSnapshot {
  /** 标签页标识 */
  id?: string;
  /** 标签页地址 */
  url?: string;
  /** 目标类型（page / browser / service_worker 等） */
  type?: string;
  /** 是否已被调试器附加 */
  attached?: boolean;
}

/** 读取字符串字段（非字符串返回空串） */
function readString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** 判断地址是否为空白页（尚未提交导航或停留 about:blank） */
export function isBlankRelayTabUrl(url: string | undefined): boolean {
  const trimmed = readString(url).trim();
  return trimmed === '' || trimmed === 'about:blank' || trimmed.startsWith('about:blank#');
}

/** 判断快照是否为陈旧空白标签（只统计可驱动的 page 目标） */
export function isStaleBlankRelayTab(tab: RelayTabSnapshot | null | undefined): boolean {
  if (!tab) {
    return false;
  }
  const type = readString(tab.type).toLowerCase();
  if (type && type !== 'page') {
    return false;
  }
  return isBlankRelayTabUrl(tab.url);
}

/** 从 `/json/list` 响应中筛选陈旧空白标签 */
export function selectStaleBlankRelayTabs(
  value: unknown,
): RelayTabSnapshot[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((entry): entry is RelayTabSnapshot => {
    if (!entry || typeof entry !== 'object') {
      return false;
    }
    return isStaleBlankRelayTab(entry as RelayTabSnapshot);
  });
}

/** 生成陈旧空白标签的失败日志文案（无陈旧标签时返回 null） */
export function describeStaleBlankRelayTabs(
  tabs: readonly RelayTabSnapshot[],
): string | null {
  if (tabs.length === 0) {
    return null;
  }
  const ids = tabs
    .map((tab) => readString(tab.id) || '?')
    .slice(0, 5)
    .join(', ');
  const suffix = tabs.length > 5 ? ', ...' : '';
  return `relay browser has ${tabs.length} stale blank tab(s) [${ids}${suffix}]; close them or navigate them to a real page`;
}
