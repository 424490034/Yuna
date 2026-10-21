// info 能力动作标签与链解析（主进程侧）：方法名到可读语义的映射与逐步拼接
// info 未知方法一律按执行类呈现（「执行 <方法名>」），避免摘要回落为观察类文案而掩盖真实写操作
// info 链内关键实参（键入文本、目标窗口 / 元素句柄）随动作名一并展示，供人工确认环节核对

/** 桌面方法的可读动作名 */
export const DESKTOP_ACTION_LABELS: Record<string, string> = {
  capabilities: '读取桌面能力',
  displays: '枚举显示器',
  windows: '枚举窗口',
  window: '定位窗口',
  focusedWindow: '读取当前窗口',
  screenshot: '截取屏幕',
  elementAt: '读取坐标处元素',
  focusedElement: '读取当前焦点元素',
  ref: '读取无障碍节点',
  click: '点击',
  doubleClick: '双击',
  move: '移动指针',
  drag: '拖拽',
  scroll: '滚动',
  type: '输入文本',
  press: '按键',
  'clipboard.read': '读取剪贴板',
  'clipboard.write': '写入剪贴板',
  ax: '读取窗口无障碍树',
  find: '查找元素',
  raise: '置前窗口',
  setValue: '设置元素值',
  perform: '执行元素动作',
  focus: '聚焦元素',
  bounds: '读取元素位置',
  attributes: '读取元素属性',
  actions: '读取元素可用动作',
  parent: '读取父元素',
  children: '读取子元素',
  value: '读取元素值',
};

/** 浏览器方法的可读动作名 */
export const BROWSER_ACTION_LABELS: Record<string, string> = {
  goto: '打开网址',
  back: '后退',
  forward: '前进',
  reload: '刷新',
  title: '读取标题',
  url: '读取网址',
  text: '读取页面文本',
  html: '读取页面 HTML',
  value: '读取输入值',
  attr: '读取元素属性',
  count: '统计匹配元素',
  box: '读取元素位置',
  styles: '读取元素样式',
  isVisible: '判断元素可见',
  isEnabled: '判断元素可用',
  isChecked: '判断元素选中',
  click: '点击元素',
  dblclick: '双击元素',
  hover: '悬停元素',
  focus: '聚焦元素',
  check: '勾选元素',
  uncheck: '取消勾选',
  type: '输入文本',
  fill: '填充输入框',
  press: '按键',
  select: '选择下拉项',
  uploadFile: '上传文件',
  waitFor: '等待元素',
  waitForSelector: '等待选择器',
  waitForUrl: '等待网址',
  waitForText: '等待文本',
  ariaSnapshot: '读取无障碍树',
  observe: '观察页面元素',
  screenshot: '截取页面',
  evaluate: '执行页面脚本',
  emulate: '模拟设备环境',
  clipboardWrite: '写入剪贴板',
  clipboardRead: '读取剪贴板',
  route: '拦截网络请求',
};

/** 链摘要解析入参 */
export interface ChainActionLabelsInput {
  /** 方法链原始入参 */
  chain: unknown;
  /** 方法名到可读动作名的映射表 */
  labels: Record<string, string>;
  /** 链为空或全部非法时的兜底文案 */
  fallback: string;
}

/** 摘要中键入文本的截断上限 */
export const SUMMARY_TEXT_LIMIT = 80;

/** 摘要中路径与地址的截断上限 */
export const SUMMARY_PATH_LIMIT = 160;

/** 需要在摘要中展示文本实参的方法（键入 / 写值 / 填充 / 按键 / 上传） */
const TEXT_DETAIL_METHODS = new Set(['type', 'setValue', 'clipboard.write', 'fill', 'press', 'uploadFile']);

/** 需要在摘要中展示目标实参的方法（窗口句柄与元素句柄） */
const TARGET_DETAIL_METHODS = new Set(['window', 'ref']);

/** 读取方法链单步的方法名（非法单步返回空串） */
function readStepMethod(step: unknown): string {
  if (!step || typeof step !== 'object' || Array.isArray(step)) {
    return '';
  }
  const method = (step as { method?: unknown }).method;
  return typeof method === 'string' ? method : '';
}

/** 读取方法链单步的实参列表（非法单步返回空数组） */
function readStepArgs(step: unknown): unknown[] {
  if (!step || typeof step !== 'object' || Array.isArray(step)) {
    return [];
  }
  const args = (step as { args?: unknown }).args;
  return Array.isArray(args) ? args : [];
}

/** 截断超长文本并标注（保留可读前缀，避免审批卡被长文本撑爆） */
export function truncateSummaryText(text: string, limit: number): string {
  if (text.length <= limit) {
    return text;
  }
  return `${text.slice(0, limit)}…（已截断）`;
}

/** 读取单步的目标实参描述（窗口句柄 / 元素句柄 / 过滤条件） */
function readTargetDetail(step: unknown): string {
  const first = readStepArgs(step)[0];
  if (typeof first === 'string' || typeof first === 'number') {
    return truncateSummaryText(String(first), SUMMARY_PATH_LIMIT);
  }
  if (first && typeof first === 'object' && !Array.isArray(first)) {
    const selector = first as { id?: unknown; app?: unknown; title?: unknown };
    if (typeof selector.title === 'string' && selector.title) {
      return truncateSummaryText(selector.title, SUMMARY_PATH_LIMIT);
    }
    if (typeof selector.app === 'string' && selector.app) {
      return truncateSummaryText(selector.app, SUMMARY_PATH_LIMIT);
    }
    if (typeof selector.id === 'string' || typeof selector.id === 'number') {
      return truncateSummaryText(String(selector.id), SUMMARY_PATH_LIMIT);
    }
  }
  return '';
}

/** 读取单步的文本实参（键入 / 写值内容） */
function readTextDetail(step: unknown): string {
  for (const arg of readStepArgs(step)) {
    if (typeof arg === 'string' && arg.length > 0) {
      return truncateSummaryText(arg, SUMMARY_TEXT_LIMIT);
    }
  }
  return '';
}

/** 生成单步动作文案（动作名 + 关键实参，未知方法按执行类呈现） */
function stepActionLabel(step: unknown, labels: Record<string, string>): string {
  const method = readStepMethod(step);
  if (!method) {
    return '';
  }
  const label = Object.hasOwn(labels, method) ? labels[method] : `执行 ${method}`;
  if (TARGET_DETAIL_METHODS.has(method)) {
    const target = readTargetDetail(step);
    return target ? `${label}（${target}）` : label;
  }
  if (TEXT_DETAIL_METHODS.has(method)) {
    const text = readTextDetail(step);
    return text ? `${label}「${text}」` : label;
  }
  return label;
}

/**
 * 解析方法链为可读动作序列（逐步映射语义，以 → 连接）。
 * 未知方法退化为「执行 <方法名>」，保证摘要始终按执行类呈现而非回落为观察类文案。
 */
export function chainActionLabels(input: ChainActionLabelsInput): string {
  const chain = input.chain;
  if (!Array.isArray(chain) || chain.length === 0) {
    return input.fallback;
  }
  const labels: string[] = [];
  for (const step of chain) {
    const label = stepActionLabel(step, input.labels);
    if (label) {
      labels.push(label);
    }
  }
  return labels.length > 0 ? labels.join(' → ') : input.fallback;
}
