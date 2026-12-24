// info 统一浏览器能力动作到 Edge 独立浏览器动作的映射（纯函数，主进程路由与单测共用）
// info 统一能力动作为 6 个高层动作，Edge 原生动作沿用既有浏览器控制语义，二者字段在此收敛

/** Edge 浏览器能力映射后的动作入参 */
export interface EdgeCapabilityMappedInput {
  /** Edge 原生动作名 */
  action: string;
  /** 导航目标 URL */
  url?: string;
  /** 目标标签页 id（由调用方按 target 解析后注入） */
  tabId?: string;
  /** CSS 选择器 */
  selector?: string;
  /** 输入文本 */
  text?: string;
  /** 按键名 */
  key?: string;
  /** 滚动定位选择器或下拉值 */
  value?: string;
  /** 纵向滚动距离 */
  deltaY?: number;
  /** 超时毫秒 */
  timeoutMs?: number;
  /** 截图保存路径（工作区相对） */
  filePath?: string;
  /** 等待元素可见 */
  visible?: boolean;
}

/** 映射结果联合类型 */
export type EdgeCapabilityMapResult =
  | { ok: true; input: EdgeCapabilityMappedInput }
  | { ok: false; reason: string };

/** 读取普通对象（数组与空值视为缺失） */
function toRecord(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return undefined;
}

/** 读取非空字符串 */
function readString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/** 构造映射失败结果 */
function fail(reason: string): EdgeCapabilityMapResult {
  return { ok: false, reason };
}

/** 读取通用超时字段（兼容 timeout_ms 与 timeoutMs） */
function readTimeout(record: Record<string, unknown>): { timeoutMs?: number } {
  const raw = record.timeout_ms ?? record.timeoutMs;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return { timeoutMs: raw };
  }
  return {};
}

/** 映射 act 交互类动作 */
function mapAct(record: Record<string, unknown>): EdgeCapabilityMapResult {
  const operation = readString(record.operation);
  const timeout = readTimeout(record);
  switch (operation) {
    case 'click': {
      const selector = readString(record.selector);
      if (!selector) {
        return fail('click 操作需要 selector 参数（Edge 浏览器窗口暂不支持仅按 role/name 定位）。');
      }
      return { ok: true, input: { action: 'clickElement', selector, ...timeout } };
    }
    case 'fill': {
      const selector = readString(record.selector);
      if (!selector) {
        return fail('fill 操作需要 selector 参数。');
      }
      const text = readString(record.value) ?? readString(record.text);
      if (text === undefined) {
        return fail('fill 操作需要 value 参数。');
      }
      return { ok: true, input: { action: 'inputText', selector, text, ...timeout } };
    }
    case 'press_key': {
      const key = readString(record.key);
      if (!key) {
        return fail('press_key 操作需要 key 参数。');
      }
      return { ok: true, input: { action: 'pressKey', key, ...timeout } };
    }
    case 'hover': {
      const selector = readString(record.selector);
      if (!selector) {
        return fail('hover 操作需要 selector 参数。');
      }
      return { ok: true, input: { action: 'hover', selector, ...timeout } };
    }
    case 'scroll': {
      const selector = readString(record.selector);
      const value = readString(record.value);
      if (!selector && value === undefined) {
        return fail('scroll 操作需要 value（滚动像素或对齐选择器）或 selector 参数。');
      }
      const input: EdgeCapabilityMappedInput = { action: 'scroll' };
      if (selector) {
        input.selector = selector;
        if (value !== undefined) {
          input.value = value;
        }
      } else if (value !== undefined) {
        input.value = value;
        if (/^-?\d+$/.test(value.trim())) {
          input.deltaY = Number(value);
        }
      }
      return { ok: true, input: { ...input, ...timeout } };
    }
    case 'wait': {
      const selector = readString(record.selector);
      if (!selector) {
        return fail('wait 操作需要 selector 参数。');
      }
      return { ok: true, input: { action: 'waitForSelector', selector, ...timeout } };
    }
    case 'navigate': {
      const url = readString(record.url) ?? readString(record.value);
      if (!url) {
        return fail('navigate 操作需要 url 参数。');
      }
      return { ok: true, input: { action: 'navigate', url, ...timeout } };
    }
    default:
      return fail(`act 操作缺少或不支持 operation：${String(record.operation ?? '')}`);
  }
}

/**
 * 把统一浏览器能力动作映射为 Edge 原生浏览器动作
 * @param raw 模型侧统一能力入参
 */
export function mapCapabilityBrowserAction(raw: unknown): EdgeCapabilityMapResult {
  const record = toRecord(raw);
  if (!record) {
    return fail('浏览器动作参数必须是对象。');
  }
  const timeout = readTimeout(record);
  switch (readString(record.action)) {
    case 'status':
      return { ok: true, input: { action: 'getState' } };
    case 'open': {
      const url = readString(record.url);
      if (!url) {
        return fail('open 动作缺少 url 参数。');
      }
      return { ok: true, input: { action: 'navigate', url, ...timeout } };
    }
    case 'snapshot':
      return { ok: true, input: { action: 'readPage', ...timeout } };
    case 'screenshot': {
      if (record.full_page === true) {
        return fail('Edge 浏览器窗口暂不支持整页截图，请去掉 full_page 后重试。');
      }
      const filePath = readString(record.path);
      return {
        ok: true,
        input: {
          action: 'screenshotPage',
          ...(filePath ? { filePath } : {}),
          ...timeout,
        },
      };
    }
    case 'close':
      return { ok: true, input: { action: 'closeTab' } };
    case 'act':
      return mapAct(record);
    default:
      return fail(`未知的浏览器动作：${String(record.action ?? '')}`);
  }
}

/** 读取统一能力入参的 target 字段（标签页标题或 URL 片段） */
export function readCapabilityTarget(raw: unknown): string | undefined {
  const record = toRecord(raw);
  return record ? readString(record.target) : undefined;
}
