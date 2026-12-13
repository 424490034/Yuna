// info 工具步骤意图描述：把工具名与参数转成简短动作文案、图标与指针几何

/** 步骤行展示的图标类别 */
export type StepIcon =
  | 'click'
  | 'type'
  | 'scroll'
  | 'navigate'
  | 'screenshot'
  | 'terminal'
  | 'file'
  | 'search'
  | 'page'
  | 'wait'
  | 'agent'
  | 'ask'
  | 'plan'
  | 'tool';

/** 截图坐标系中的一个点 */
export interface Point {
  x: number;
  y: number;
}

/** 一个工具调用的可读描述 */
export interface StepDescription {
  /** 图标类别 */
  icon: StepIcon;
  /** 完成态文案 */
  done: string;
  /** 进行态文案 */
  live: string;
  /** 点击位置（参数含坐标时） */
  point?: Point;
  /** 拖拽起止点（参数含坐标时） */
  drag?: { from: Point; to: Point };
}

/** 目标文本最大长度 */
const MAX_TARGET = 48;

/** 判断是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** 压缩空白并截断文本 */
function clip(text: string, max = MAX_TARGET): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1)}…`;
}

/** 取路径最后一段 */
function basename(path: string): string {
  const trimmed = path.replace(/\/+$/, '');
  return trimmed.slice(trimmed.lastIndexOf('/') + 1) || path;
}

/** 读取第一个非空字符串字段 */
function field(args: Record<string, unknown>, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = args[key];
    if (typeof value === 'string' && value.trim() !== '') {
      return value;
    }
  }
  return null;
}

/** 从网址取主机名 */
function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** 网址的口语化短写：主机名 + 短路径 */
function sayUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname === '/' ? '' : parsed.pathname;
    return clip(`${parsed.host}${path}`);
  } catch {
    return clip(url);
  }
}

/** 用中文引号包裹具名目标 */
function quoted(text: string): string {
  return `“${clip(text)}”`;
}

/**
 * 生成一个工具调用的描述
 * @param name 工具名
 * @param rawArgs 原始参数
 * @param intent 模型给出的意图
 */
export function describeStep(
  name: string | undefined,
  rawArgs: unknown,
  intent: string | undefined,
): StepDescription {
  const args = isRecord(rawArgs) ? rawArgs : {};
  const hint = intent?.trim() || null;
  const tool = typeof name === 'string' ? name.trim() : '';
  switch (tool) {
    case 'bash':
    case 'shell':
    case 'terminal': {
      const command = field(args, 'command', 'cmd');
      const shown = command === null ? '命令' : `\`${clip(command.split('\n')[0], 44)}\``;
      return { icon: 'terminal', done: `运行 ${shown}`, live: `正在运行 ${shown}` };
    }
    case 'read': {
      const path = field(args, 'path', 'file_path');
      if (path === null) {
        return { icon: 'file', done: '读取文件', live: '正在读取文件' };
      }
      if (/^https?:\/\//.test(path)) {
        return { icon: 'navigate', done: `读取 ${sayUrl(path)}`, live: `正在读取 ${sayUrl(path)}` };
      }
      const file = `\`${clip(basename(path.replace(/:[\d,+\-:a-z]*$/i, '')))}\``;
      return { icon: 'file', done: `读取 ${file}`, live: `正在读取 ${file}` };
    }
    case 'write': {
      const path = field(args, 'path', 'file_path');
      const file = path === null ? '文件' : `\`${clip(basename(path))}\``;
      return { icon: 'file', done: `写入 ${file}`, live: `正在写入 ${file}` };
    }
    case 'edit':
    case 'ast_edit':
    case 'patch': {
      const path = field(args, 'path', 'file_path');
      const file = path === null ? '文件' : `\`${clip(basename(path))}\``;
      return { icon: 'file', done: `编辑 ${file}`, live: `正在编辑 ${file}` };
    }
    case 'grep':
    case 'search':
    case 'ast_grep': {
      const pattern = field(args, 'pattern', 'query');
      const what = pattern === null ? '内容' : `\`${clip(pattern, 36)}\``;
      return { icon: 'search', done: `搜索 ${what}`, live: `正在搜索 ${what}` };
    }
    case 'find':
    case 'glob': {
      const what = field(args, 'query', 'pattern', 'path');
      return what === null
        ? { icon: 'search', done: '查找文件', live: '正在查找文件' }
        : { icon: 'search', done: `查找 ${clip(what, 40)}`, live: `正在查找 ${clip(what, 40)}` };
    }
    case 'web_search': {
      const query = field(args, 'query');
      const what = query === null ? '网页' : `“${clip(query, 36)}”`;
      return { icon: 'search', done: `搜索 ${what}`, live: `正在搜索 ${what}` };
    }
    case 'fetch': {
      const url = field(args, 'url');
      const what = url === null ? '页面' : sayUrl(url);
      return { icon: 'navigate', done: `抓取 ${what}`, live: `正在抓取 ${what}` };
    }
    case 'screenshot':
    case 'capture': {
      return { icon: 'screenshot', done: '截图', live: '正在截图' };
    }
    case 'click':
    case 'clickAt': {
      const x = typeof args.x === 'number' ? args.x : null;
      const y = typeof args.y === 'number' ? args.y : null;
      if (x !== null && y !== null) {
        const point = { x, y };
        return {
          icon: 'click',
          done: `点击 ${Math.round(x)}, ${Math.round(y)}`,
          live: `正在点击 ${Math.round(x)}, ${Math.round(y)}`,
          point,
        };
      }
      const target = field(args, 'target', 'selector', 'text');
      return { icon: 'click', done: `点击 ${target === null ? '元素' : quoted(target)}`, live: `正在点击 ${target === null ? '元素' : quoted(target)}` };
    }
    case 'type':
    case 'fill': {
      const target = field(args, 'target', 'selector', 'placeholder');
      return { icon: 'type', done: `输入 ${target === null ? '文本' : quoted(target)}`, live: `正在输入 ${target === null ? '文本' : quoted(target)}` };
    }
    case 'press': {
      const key = field(args, 'key');
      return { icon: 'type', done: `按键 ${key === null ? '' : clip(key, 24)}`.trim(), live: `正在按键 ${key === null ? '' : clip(key, 24)}`.trim() };
    }
    case 'scroll': {
      const dy = typeof args.dy === 'number' ? args.dy : typeof args.y === 'number' ? args.y : undefined;
      const direction = dy === undefined || dy === 0 ? '' : dy > 0 ? ' 向下' : ' 向上';
      return { icon: 'scroll', done: `滚动${direction}`, live: `正在滚动${direction}` };
    }
    case 'drag': {
      const from = isRecord(args.from) && typeof args.from.x === 'number' && typeof args.from.y === 'number'
        ? { x: args.from.x, y: args.from.y }
        : null;
      const to = isRecord(args.to) && typeof args.to.x === 'number' && typeof args.to.y === 'number'
        ? { x: args.to.x, y: args.to.y }
        : null;
      return {
        icon: 'scroll',
        done: '拖拽',
        live: '正在拖拽',
        ...(from !== null && to !== null ? { drag: { from, to } } : {}),
      };
    }
    case 'browser':
    case 'navigate':
    case 'goto':
    case 'open': {
      const url = field(args, 'url');
      return url === null
        ? { icon: 'navigate', done: '打开页面', live: '正在打开页面' }
        : { icon: 'navigate', done: `前往 ${sayUrl(url)}`, live: `正在前往 ${sayUrl(url)}` };
    }
    case 'eval':
    case 'js':
    case 'python': {
      const title = field(args, 'title');
      return { icon: 'terminal', done: title ?? '运行页面脚本', live: title ?? '正在运行页面脚本' };
    }
    case 'task': {
      const count = Array.isArray(args.tasks) ? args.tasks.length : 1;
      const what = count <= 1 ? '子代理' : `${count} 个子代理`;
      return { icon: 'agent', done: `启动 ${what}`, live: `正在启动 ${what}` };
    }
    case 'wait': {
      return { icon: 'wait', done: '等待后台任务', live: '正在等待后台任务' };
    }
    case 'ask': {
      return { icon: 'ask', done: '向你提问', live: '正在向你提问' };
    }
    case 'todo':
    case 'todo_write': {
      return { icon: 'plan', done: '更新计划', live: '正在更新计划' };
    }
    default: {
      if (tool === '') {
        // info 缺少工具名时给出通用进行态，确保运行中样式可读
        return { icon: 'tool', done: '工具调用完成', live: '工具调用中…' };
      }
      const label = hint ?? tool.replaceAll('_', ' ');
      return { icon: 'tool', done: hint ?? `使用了 ${label}`, live: hint ?? `正在使用 ${label}` };
    }
  }
}
