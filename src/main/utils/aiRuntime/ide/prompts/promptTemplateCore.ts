/**
 * promptTemplateCore — 极简条件模板渲染核（无 IO、无第三方依赖）。
 *
 * 支持 OMP 蓝本所需的语法子集：
 * - 变量：{{path}}、{{this}}、{{@index}}（点号取值；缺失或对象返回空串）
 * - 条件：{{#if path}}…{{else}}…{{/if}}、{{#unless path}}…{{/unless}}
 * - 遍历：{{#each path}}…{{/each}}（数组；项内可用 {{this}}/{{@index}}/字段名）
 * - 工具门控：{{#has tools "a" "b"}}…{{/has}}（任一工具存在即为真）
 * - 比较：{{#when path "==" value}}…{{else}}…{{/when}}（支持 == / !=）
 * 未知块按 if 语义兜底、未知变量渲染为空串，保证模板演进不崩。
 */

/** 模板数据根类型（值为渲染期已知的任意结构） */
export type PromptTemplateData = Record<string, unknown>;

/** 渲染作用域（root 恒为数据根，current/index 由 each 提供） */
interface RenderScope {
  /** 数据根 */
  root: PromptTemplateData;
  /** 当前项（each 内） */
  current: unknown;
  /** 当前下标（each 内） */
  index: number;
}

/** 模板节点 */
type TemplateNode =
  | { kind: 'text'; value: string }
  | { kind: 'var'; path: string }
  | {
      kind: 'block';
      helper: string;
      args: string[];
      children: TemplateNode[];
      elseChildren: TemplateNode[];
    };

/** 块构建栈帧 */
interface BlockFrame {
  node: Extract<TemplateNode, { kind: 'block' }>;
  inElse: boolean;
}

/** 是否键值记录 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 拆分标签参数（保留引号内空格；剥离首尾引号） */
function splitTagArgs(raw: string): string[] {
  const args: string[] = [];
  const pattern = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(raw)) !== null) {
    args.push(match[1] ?? match[2] ?? match[3] ?? '');
  }
  return args;
}

/**
 * 词法解析：把模板拆成节点树。
 * @param template 模板源文本
 */
export function parsePromptTemplate(template: string): TemplateNode[] {
  const root: TemplateNode[] = [];
  const stack: BlockFrame[] = [];
  const currentList = (): TemplateNode[] => {
    const frame = stack[stack.length - 1];
    if (!frame) {
      return root;
    }
    return frame.inElse ? frame.node.elseChildren : frame.node.children;
  };
  let cursor = 0;
  while (cursor < template.length) {
    const open = template.indexOf('{{', cursor);
    if (open < 0) {
      currentList().push({ kind: 'text', value: template.slice(cursor) });
      break;
    }
    if (open > cursor) {
      currentList().push({ kind: 'text', value: template.slice(cursor, open) });
    }
    const close = template.indexOf('}}', open + 2);
    if (close < 0) {
      currentList().push({ kind: 'text', value: template.slice(open) });
      break;
    }
    const tag = template.slice(open + 2, close).trim();
    cursor = close + 2;
    if (tag === 'else') {
      const frame = stack[stack.length - 1];
      if (frame) {
        frame.inElse = true;
      }
      continue;
    }
    if (tag.startsWith('/')) {
      stack.pop();
      continue;
    }
    if (tag.startsWith('#')) {
      const [helper = '', ...args] = splitTagArgs(tag.slice(1));
      const node: Extract<TemplateNode, { kind: 'block' }> = {
        kind: 'block',
        helper,
        args,
        children: [],
        elseChildren: [],
      };
      currentList().push(node);
      stack.push({ node, inElse: false });
      continue;
    }
    currentList().push({ kind: 'var', path: tag });
  }
  return root;
}

/** 真值判定（空串/0/false/null/空数组/空对象为假） */
function isTruthy(value: unknown): boolean {
  if (value === null || value === undefined || value === false) {
    return false;
  }
  if (typeof value === 'number') {
    return value !== 0;
  }
  if (typeof value === 'string') {
    return value.trim().length > 0;
  }
  if (Array.isArray(value)) {
    return value.length > 0;
  }
  if (isRecord(value)) {
    return Object.keys(value).length > 0;
  }
  return true;
}

/** 在对象上按单段键取值 */
function readKey(source: unknown, key: string): unknown {
  return isRecord(source) ? source[key] : undefined;
}

/**
 * 解析点号路径：优先当前项，其次数据根；支持 this/@index。
 * @param scope 渲染作用域
 * @param rawPath 原始路径
 */
function resolvePath(scope: RenderScope, rawPath: string): unknown {
  const path = rawPath.trim();
  if (!path) {
    return undefined;
  }
  if (path === 'this') {
    return scope.current;
  }
  if (path === '@index') {
    return scope.index;
  }
  const segs = path.split('.');
  const first = segs[0];
  const startsOnCurrent = isRecord(scope.current) && Object.prototype.hasOwnProperty.call(scope.current, first);
  let value: unknown = startsOnCurrent ? scope.current : scope.root;
  for (const seg of segs) {
    value = readKey(value, seg);
    if (value === undefined) {
      return undefined;
    }
  }
  return value;
}

/** 变量输出：仅渲染原始标量，数组/对象渲染为空串避免噪声 */
function formatVar(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return '';
}

/** 渲染一组节点 */
function renderNodes(nodes: TemplateNode[], scope: RenderScope): string {
  let out = '';
  for (const node of nodes) {
    out += renderNode(node, scope);
  }
  return out;
}

/** 渲染单节点 */
function renderNode(node: TemplateNode, scope: RenderScope): string {
  if (node.kind === 'text') {
    return node.value;
  }
  if (node.kind === 'var') {
    return formatVar(resolvePath(scope, node.path));
  }
  const first = node.args[0] ?? '';
  switch (node.helper) {
    case 'if':
      return isTruthy(resolvePath(scope, first))
        ? renderNodes(node.children, scope)
        : renderNodes(node.elseChildren, scope);
    case 'unless':
      return isTruthy(resolvePath(scope, first))
        ? renderNodes(node.elseChildren, scope)
        : renderNodes(node.children, scope);
    case 'each': {
      const list = resolvePath(scope, first);
      if (!Array.isArray(list)) {
        return renderNodes(node.elseChildren, scope);
      }
      return list
        .map((item, index) => renderNodes(node.children, { root: scope.root, current: item, index }))
        .join('');
    }
    case 'has': {
      const tools = resolvePath(scope, first);
      const wanted = node.args.slice(1);
      const present = Array.isArray(tools) && wanted.some((name) => tools.includes(name));
      return present ? renderNodes(node.children, scope) : renderNodes(node.elseChildren, scope);
    }
    case 'when': {
      const left = String(resolvePath(scope, first) ?? '');
      const op = node.args[1] ?? '==';
      const right = node.args[2] ?? '';
      const equal = left === right;
      const pass = op === '!=' ? !equal : equal;
      return pass ? renderNodes(node.children, scope) : renderNodes(node.elseChildren, scope);
    }
    default:
      // info 未知块按 if 语义兜底，避免模板演进导致渲染崩溃
      return isTruthy(resolvePath(scope, first))
        ? renderNodes(node.children, scope)
        : renderNodes(node.elseChildren, scope);
  }
}

/**
 * 渲染模板为最终文本（多余空行折叠为两行）。
 * @param template 模板源文本
 * @param data 数据根
 */
export function renderPromptTemplate(template: string, data: PromptTemplateData): string {
  const nodes = parsePromptTemplate(template);
  const rendered = renderNodes(nodes, { root: data, current: undefined, index: 0 });
  return rendered
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
