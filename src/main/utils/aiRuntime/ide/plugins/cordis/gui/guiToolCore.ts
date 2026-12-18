/**
 * guiToolCore — GUI 结构化工具内核：元素 token 快照存储、无障碍树解析与坐标换算。
 *
 * 职责：
 *   1. 按会话维护快照与元素 token，统一校验快照 TTL
 *   2. 解析原生无障碍树文本为可检索的元素记录
 *   3. 提供 zoom 裁剪区域的坐标换算纯函数
 *
 * 约束：不引入 IO 依赖，便于单测覆盖过期、查询与坐标映射。
 */

/** 矩形区域（像素坐标） */
export interface GuiBounds {
  /** 左上角 x */
  x: number;
  /** 左上角 y */
  y: number;
  /** 宽度 */
  width: number;
  /** 高度 */
  height: number;
}

/** 快照元素记录 */
export interface GuiElementRecord {
  /** 对外元素 token（如 e1） */
  token: string;
  /** 原生 provider 元素 id */
  providerElementId: string;
  /** 所属快照键 */
  snapshotKey: string;
  /** 控件类型 */
  controlType: string;
  /** 控件名称 */
  name: string;
  /** 控件边界（原生返回 details 时存在） */
  bounds?: GuiBounds;
  /** 检索文本（小写） */
  searchText: string;
}

/** 快照记录 */
export interface GuiSnapshotRecord {
  /** 快照键（如 s1） */
  key: string;
  /** 所属应用句柄 */
  appHandle: string;
  /** 所属窗口 id */
  windowId?: string;
  /** provider 快照 id */
  providerSnapshotId: string;
  /** 创建时间戳 */
  createdAt: number;
  /** 过期时间戳 */
  expiresAt: number;
  /** 元素列表 */
  elements: GuiElementRecord[];
}

/** zoom 区域记录 */
export interface GuiZoomRecord {
  /** zoom 标识（如 z1） */
  zoomId: string;
  /** 所属应用句柄 */
  appHandle: string;
  /** 所属窗口 id */
  windowId: string;
  /** 过期时间戳 */
  expiresAt: number;
  /** 原截图几何 */
  screenshot: {
    pixelWidth: number;
    pixelHeight: number;
    bounds: GuiBounds;
  };
  /** 裁剪区域（原截图像素坐标） */
  crop: GuiBounds;
  /** 输出尺寸 */
  output: { width: number; height: number };
}

/** GUI 工具结构化错误 */
export class GuiToolError extends Error {
  /** 稳定错误码 */
  readonly code: string;

  constructor(code: string, message: string) {
    super(`${code}: ${message}`);
    this.name = 'GuiToolError';
    this.code = code;
  }
}

/** 快照默认 TTL：300 秒 */
export const DEFAULT_GUI_SNAPSHOT_TTL_MS = 300_000;

/**
 * 解析快照 TTL（毫秒）：显式配置优先，其次环境变量，最后默认值
 *
 * @param configured 插件配置的 ttlMs
 * @returns 正数毫秒值
 */
export function resolveGuiSnapshotTtlMs(configured?: number): number {
  if (typeof configured === 'number' && Number.isFinite(configured) && configured > 0) {
    return Math.round(configured);
  }
  const raw = process.env.YUNA_GUI_SNAPSHOT_TTL_MS;
  if (raw !== undefined) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.round(parsed);
    }
  }
  return DEFAULT_GUI_SNAPSHOT_TTL_MS;
}

/**
 * 解码 JSON 字符串字面量（失败时回退原文）
 *
 * @param quoted 带引号的字面量
 * @returns 解码后的文本
 */
function decodeQuoted(quoted: string): string {
  try {
    const parsed = JSON.parse(quoted) as unknown;
    return typeof parsed === 'string' ? parsed : quoted;
  } catch {
    return quoted.replace(/^"|"$/gu, '');
  }
}

/** 无障碍树行开头的状态标记 */
const TREE_FLAG_PATTERN = /^\s+(?:disabled|focused|selected=(?:true|false)|expanded=(?:true|false)|valueWritable=\S+|selectionWritable=(?:true|false))/u;

/**
 * 从行尾文本中分离状态标记并提取控件名称
 *
 * @param rest 控件类型之后的文本
 * @returns 控件名称与剩余文本
 */
function extractTreeName(rest: string): { name: string; remainder: string } {
  let cursor = rest;
  // info 状态标记是固定词表且不含引号，逐个跳过
  for (let guard = 0; guard < 8; guard += 1) {
    const matched = TREE_FLAG_PATTERN.exec(cursor);
    if (!matched) {
      break;
    }
    cursor = cursor.slice(matched[0].length);
  }
  // info 仅当紧随状态标记后的首个字符为引号时才视为名称，避免误取 value 字段
  const nameMatch = /^\s+"((?:[^"\\]|\\.)*)"/u.exec(cursor);
  if (!nameMatch) {
    return { name: '', remainder: cursor };
  }
  return {
    name: decodeQuoted(`"${nameMatch[1] ?? ''}"`),
    remainder: cursor.slice(nameMatch[0].length),
  };
}

/**
 * 解析无障碍树文本为元素列表
 *
 * 原生树行格式：`- [elementId] ControlType ... "Name" ... bounds=[x,y,w,h]`
 *
 * @param tree 无障碍树文本
 * @param snapshotKey 所属快照键
 * @param nextToken 分配元素 token 的工厂
 * @returns 元素记录数组
 */
export function parseAccessibilityTree(
  tree: string,
  snapshotKey: string,
  nextToken: () => string,
): GuiElementRecord[] {
  const elements: GuiElementRecord[] = [];
  if (typeof tree !== 'string' || tree.length === 0) {
    return elements;
  }
  // info 逐行匹配原生树格式，跳过不可读占位行
  const linePattern = /^\s*-\s*\[([^\]]+)\]\s+([A-Za-z][A-Za-z0-9]*)(.*)$/u;
  for (const line of tree.split(/\r?\n/u)) {
    const matched = linePattern.exec(line);
    if (!matched) {
      continue;
    }
    const providerElementId = matched[1] ?? '';
    const controlType = matched[2] ?? '';
    const rest = matched[3] ?? '';
    if (!providerElementId || !controlType) {
      continue;
    }
    // info 分离状态标记后仅取紧邻的引号名称
    const { name, remainder } = extractTreeName(rest);
    // info details 模式下提取 bounds
    const boundsMatch = /bounds=\[([-\d.]+),([-\d.]+),([-\d.]+),([-\d.]+)\]/u.exec(rest);
    let bounds: GuiBounds | undefined;
    if (boundsMatch) {
      const x = Number(boundsMatch[1]);
      const y = Number(boundsMatch[2]);
      const width = Number(boundsMatch[3]);
      const height = Number(boundsMatch[4]);
      if ([x, y, width, height].every((value) => Number.isFinite(value))) {
        bounds = { x, y, width, height };
      }
    }
    // info 文本值参与检索
    const valueMatch = /\s=\s("(?:[^"\\]|\\.)*")/u.exec(remainder);
    const value = valueMatch ? decodeQuoted(valueMatch[1] ?? '""') : '';
    elements.push({
      token: nextToken(),
      providerElementId,
      snapshotKey,
      controlType,
      name,
      ...(bounds ? { bounds } : {}),
      searchText: `${controlType} ${name} ${value}`.toLowerCase(),
    });
  }
  return elements;
}

/**
 * 判断查询是否命中元素
 *
 * @param element 元素记录
 * @param terms 小写关键词
 * @returns 全部关键词命中时为真
 */
export function matchesElementQuery(element: GuiElementRecord, terms: readonly string[]): boolean {
  if (terms.length === 0) {
    return true;
  }
  return terms.every((term) => element.searchText.includes(term));
}

/**
 * 拆分查询文本为小写关键词
 *
 * @param query 查询文本
 * @returns 关键词数组
 */
export function splitQueryTerms(query: string | undefined): string[] {
  if (!query) {
    return [];
  }
  return query
    .toLowerCase()
    .split(/\s+/u)
    .filter((term) => term.length > 0);
}

/**
 * 把元素边界从窗口坐标换算为截图像素坐标
 *
 * @param bounds 元素窗口边界
 * @param windowBounds 窗口边界
 * @param pixelWidth 截图宽
 * @param pixelHeight 截图高
 * @returns 截图像素坐标下的裁剪区域
 */
export function mapWindowBoundsToScreenshot(
  bounds: GuiBounds,
  windowBounds: GuiBounds,
  pixelWidth: number,
  pixelHeight: number,
): GuiBounds {
  const scaleX = windowBounds.width > 0 ? pixelWidth / windowBounds.width : 1;
  const scaleY = windowBounds.height > 0 ? pixelHeight / windowBounds.height : 1;
  const x = (bounds.x - windowBounds.x) * scaleX;
  const y = (bounds.y - windowBounds.y) * scaleY;
  return {
    x: Math.max(0, Math.round(x)),
    y: Math.max(0, Math.round(y)),
    width: Math.max(1, Math.round(bounds.width * scaleX)),
    height: Math.max(1, Math.round(bounds.height * scaleY)),
  };
}

/**
 * 裁剪区域限制在原图范围内
 *
 * @param region 原始区域
 * @param pixelWidth 原图宽
 * @param pixelHeight 原图高
 * @returns 合法裁剪区域
 */
export function clampCropRegion(
  region: GuiBounds,
  pixelWidth: number,
  pixelHeight: number,
): GuiBounds {
  const valid = [region.x, region.y, region.width, region.height, pixelWidth, pixelHeight].every((value) =>
    Number.isFinite(value),
  );
  if (!valid || pixelWidth < 1 || pixelHeight < 1 || region.width < 1 || region.height < 1) {
    throw new GuiToolError('INVALID_REGION', '裁剪区域尺寸非法');
  }
  if (region.x >= pixelWidth || region.y >= pixelHeight || region.x + region.width <= 0 || region.y + region.height <= 0) {
    throw new GuiToolError('INVALID_REGION', '裁剪区域超出截图范围');
  }
  const left = Math.max(0, region.x);
  const top = Math.max(0, region.y);
  const right = Math.min(pixelWidth, region.x + region.width);
  const bottom = Math.min(pixelHeight, region.y + region.height);
  if (right - left < 1 || bottom - top < 1) {
    throw new GuiToolError('INVALID_REGION', '裁剪区域超出截图范围');
  }
  const x = Math.floor(left);
  const y = Math.floor(top);
  const width = Math.min(pixelWidth - x, Math.max(1, Math.floor(right - x)));
  const height = Math.min(pixelHeight - y, Math.max(1, Math.floor(bottom - y)));
  return { x, y, width, height };
}

/**
 * 把 zoom 输出图中的坐标换算为原截图像素坐标
 *
 * @param zoom zoom 记录
 * @param x zoom 图内的 x
 * @param y zoom 图内的 y
 * @returns 原截图坐标及比例元数据
 */
export function mapZoomPointToScreenshot(
  zoom: GuiZoomRecord,
  x: number,
  y: number,
): { x: number; y: number; scaleX: number; scaleY: number } {
  const scaleX = zoom.crop.width / Math.max(1, zoom.output.width);
  const scaleY = zoom.crop.height / Math.max(1, zoom.output.height);
  return {
    x: Math.round(zoom.crop.x + x * scaleX),
    y: Math.round(zoom.crop.y + y * scaleY),
    scaleX,
    scaleY,
  };
}

/**
 * 按会话维护的快照/元素/zoom 存储
 */
export class GuiSnapshotStore {
  /** 快照 TTL（毫秒） */
  readonly ttlMs: number;
  /** 会话 → 快照表 */
  private readonly snapshotsByAgent = new WeakMap<object, Map<string, GuiSnapshotRecord>>();
  /** 会话 → 元素 token 表 */
  private readonly elementsByAgent = new WeakMap<object, Map<string, GuiElementRecord>>();
  /** 会话 → zoom 表 */
  private readonly zoomsByAgent = new WeakMap<object, Map<string, GuiZoomRecord>>();
  /** 会话 → 序号状态 */
  private readonly countersByAgent = new WeakMap<object, { snapshot: number; element: number; zoom: number }>();

  constructor(ttlMs: number = resolveGuiSnapshotTtlMs()) {
    this.ttlMs = ttlMs;
  }

  /**
   * 取会话序号状态
   *
   * @param agent 会话对象
   * @returns 序号状态
   */
  private counterOf(agent: object): { snapshot: number; element: number; zoom: number } {
    const existing = this.countersByAgent.get(agent);
    if (existing) {
      return existing;
    }
    const created = { snapshot: 0, element: 0, zoom: 0 };
    this.countersByAgent.set(agent, created);
    return created;
  }

  /**
   * 登记一份新快照
   *
   * @param agent 会话对象
   * @param input 快照输入
   * @returns 新快照与本次解析出的元素
   */
  createSnapshot(
    agent: object,
    input: {
      appHandle: string;
      windowId?: string;
      providerSnapshotId: string;
      tree: string;
      now?: number;
    },
  ): { snapshot: GuiSnapshotRecord; elements: GuiElementRecord[] } {
    const counters = this.counterOf(agent);
    counters.snapshot += 1;
    const snapshotKey = `s${counters.snapshot}`;
    const now = input.now ?? Date.now();
    const elements = parseAccessibilityTree(input.tree, snapshotKey, () => {
      counters.element += 1;
      return `e${counters.element}`;
    });
    const snapshot: GuiSnapshotRecord = {
      key: snapshotKey,
      appHandle: input.appHandle,
      ...(input.windowId ? { windowId: input.windowId } : {}),
      providerSnapshotId: input.providerSnapshotId,
      createdAt: now,
      expiresAt: now + this.ttlMs,
      elements,
    };
    let snapshots = this.snapshotsByAgent.get(agent);
    if (!snapshots) {
      snapshots = new Map();
      this.snapshotsByAgent.set(agent, snapshots);
    }
    snapshots.set(snapshotKey, snapshot);
    let elementMap = this.elementsByAgent.get(agent);
    if (!elementMap) {
      elementMap = new Map();
      this.elementsByAgent.set(agent, elementMap);
    }
    for (const element of elements) {
      elementMap.set(element.token, element);
    }
    return { snapshot, elements };
  }

  /**
   * 读取最近一份快照（可附带清理过期项）
   *
   * @param agent 会话对象
   * @returns 最近快照或 undefined
   */
  latestSnapshot(agent: object): GuiSnapshotRecord | undefined {
    const snapshots = this.snapshotsByAgent.get(agent);
    if (!snapshots) {
      return undefined;
    }
    let latest: GuiSnapshotRecord | undefined;
    for (const snapshot of snapshots.values()) {
      if (!latest || snapshot.createdAt >= latest.createdAt) {
        latest = snapshot;
      }
    }
    return latest;
  }

  /**
   * 通过元素 token 解析元素与快照（校验 TTL）
   *
   * @param agent 会话对象
   * @param token 元素 token
   * @param now 当前时间
   * @returns 元素与所属快照
   */
  resolveElement(
    agent: object,
    token: string,
    now: number = Date.now(),
  ): { element: GuiElementRecord; snapshot: GuiSnapshotRecord } {
    const elementMap = this.elementsByAgent.get(agent);
    const element = elementMap?.get(token);
    const snapshots = this.snapshotsByAgent.get(agent);
    const snapshot = element ? snapshots?.get(element.snapshotKey) : undefined;
    if (!element || !snapshot) {
      throw new GuiToolError('UNKNOWN_ELEMENT', `未知元素 token "${token}"，请先调用 observe 获取最新快照`);
    }
    if (now > snapshot.expiresAt) {
      this.dropSnapshot(agent, snapshot.key);
      throw new GuiToolError(
        'STALE_SNAPSHOT',
        `快照 ${snapshot.key} 已过期（TTL ${this.ttlMs}ms），请重新调用 observe`,
      );
    }
    return { element, snapshot };
  }

  /**
   * 移除快照及其元素 token
   *
   * @param agent 会话对象
   * @param snapshotKey 快照键
   */
  dropSnapshot(agent: object, snapshotKey: string): void {
    const snapshots = this.snapshotsByAgent.get(agent);
    const snapshot = snapshots?.get(snapshotKey);
    if (!snapshot) {
      return;
    }
    snapshots?.delete(snapshotKey);
    const elementMap = this.elementsByAgent.get(agent);
    for (const element of snapshot.elements) {
      elementMap?.delete(element.token);
    }
  }

  /**
   * 登记 zoom 记录
   *
   * @param agent 会话对象
   * @param input zoom 数据
   * @returns zoom 记录
   */
  createZoom(
    agent: object,
    input: {
      appHandle: string;
      windowId: string;
      screenshot: GuiZoomRecord['screenshot'];
      crop: GuiBounds;
      output: { width: number; height: number };
      now?: number;
    },
  ): GuiZoomRecord {
    const counters = this.counterOf(agent);
    counters.zoom += 1;
    const now = input.now ?? Date.now();
    const record: GuiZoomRecord = {
      zoomId: `z${counters.zoom}`,
      appHandle: input.appHandle,
      windowId: input.windowId,
      expiresAt: now + this.ttlMs,
      screenshot: input.screenshot,
      crop: input.crop,
      output: input.output,
    };
    let zooms = this.zoomsByAgent.get(agent);
    if (!zooms) {
      zooms = new Map();
      this.zoomsByAgent.set(agent, zooms);
    }
    zooms.set(record.zoomId, record);
    return record;
  }

  /**
   * 读取 zoom 记录（校验 TTL）
   *
   * @param agent 会话对象
   * @param zoomId zoom 标识
   * @param now 当前时间
   * @returns zoom 记录
   */
  resolveZoom(agent: object, zoomId: string, now: number = Date.now()): GuiZoomRecord {
    const zooms = this.zoomsByAgent.get(agent);
    const record = zooms?.get(zoomId);
    if (!record) {
      throw new GuiToolError('UNKNOWN_ZOOM', `未知 zoomId "${zoomId}"，请重新调用 zoom`);
    }
    if (now > record.expiresAt) {
      zooms?.delete(zoomId);
      throw new GuiToolError('STALE_SNAPSHOT', `zoom ${zoomId} 已过期，请重新调用 zoom`);
    }
    return record;
  }
}
