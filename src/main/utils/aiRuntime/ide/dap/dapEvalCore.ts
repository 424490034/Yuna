/**
 * DAP 变量与求值核心
 *
 * 口径：
 * - 以栈帧为入口拉取作用域，再逐层展开变量引用形成变量树，展开受深度、节点预算与环路防护三重约束；
 * - 求值默认 repl 上下文，渲染统一输出「名称: 类型 = 值」。
 */

import type { DapHostSession } from './dapHost';

/** 变量求值宿主（只需通用请求能力） */
export type DapEvalHost = Pick<DapHostSession, 'request'>;

/** DAP 变量描述 */
export interface DapVariableDescriptor {
  /** 变量名 */
  name: string;
  /** 展示值 */
  value: string;
  /** 类型 */
  type?: string;
  /** 子变量引用（0 表示无子级） */
  variablesReference: number;
}

/** DAP 作用域描述 */
export interface DapScopeDescriptor {
  /** 作用域名 */
  name: string;
  /** 变量引用 */
  variablesReference: number;
}

/** 变量树节点 */
export interface DapVariableNode {
  /** 节点名（作用域或变量名） */
  name: string;
  /** 展示值 */
  value: string;
  /** 类型 */
  type?: string;
  /** 子变量引用 */
  variablesReference: number;
  /** 已展开子节点 */
  children?: DapVariableNode[];
}

/** 变量树 */
export interface DapVariableTree {
  /** 作用域列表 */
  scopes: DapScopeDescriptor[];
  /** 每个作用域的根节点（与 scopes 顺序一致） */
  nodes: DapVariableNode[];
}

/** 求值结果 */
export interface DapEvaluationResult {
  /** 求值展示值 */
  result: string;
  /** 类型 */
  type?: string;
  /** 子变量引用 */
  variablesReference?: number;
}

/** 默认最大展开深度 */
const DEFAULT_MAX_DEPTH = 3;

/** 默认变量节点预算 */
const DEFAULT_MAX_NODES = 200;

/** 是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读取字符串字段 */
function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/** 读取数值字段 */
function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** 归一化变量描述 */
function parseVariable(raw: unknown): DapVariableDescriptor | null {
  if (!isRecord(raw) || typeof raw.name !== 'string') {
    return null;
  }
  const type = asString(raw.type);
  return {
    name: raw.name,
    value: asString(raw.value) ?? '',
    variablesReference: asNumber(raw.variablesReference) ?? 0,
    ...(type ? { type } : {}),
  };
}

/** 拉取栈帧作用域 */
export async function fetchDapScopes(host: DapEvalHost, frameId: number): Promise<DapScopeDescriptor[]> {
  const response = await host.request('scopes', { frameId });
  const scopes = response.body?.scopes;
  if (!Array.isArray(scopes)) {
    return [];
  }
  const result: DapScopeDescriptor[] = [];
  for (const raw of scopes) {
    if (!isRecord(raw)) {
      continue;
    }
    const name = asString(raw.name);
    if (name === undefined) {
      continue;
    }
    result.push({ name, variablesReference: asNumber(raw.variablesReference) ?? 0 });
  }
  return result;
}

/** 拉取变量引用下的变量列表 */
export async function fetchDapVariables(
  host: DapEvalHost,
  variablesReference: number,
): Promise<DapVariableDescriptor[]> {
  const response = await host.request('variables', { variablesReference });
  const variables = response.body?.variables;
  if (!Array.isArray(variables)) {
    return [];
  }
  return variables
    .map(parseVariable)
    .filter((variable): variable is DapVariableDescriptor => variable !== null);
}

/** 拉取栈帧的完整变量树（深度、预算与环路三重防护） */
export async function fetchDapVariableTree(
  host: DapEvalHost,
  frameId: number,
  options: { maxDepth?: number; maxNodes?: number } = {},
): Promise<DapVariableTree> {
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;
  const scopes = await fetchDapScopes(host, frameId);
  let budget = options.maxNodes ?? DEFAULT_MAX_NODES;
  const nodes: DapVariableNode[] = [];

  /** 递归展开变量子级（pathRefs 记录路径上的引用用于环路防护） */
  const expand = async (
    descriptor: DapVariableDescriptor,
    depth: number,
    pathRefs: Set<number>,
  ): Promise<DapVariableNode> => {
    budget -= 1;
    const node: DapVariableNode = {
      name: descriptor.name,
      value: descriptor.value,
      variablesReference: descriptor.variablesReference,
      ...(descriptor.type ? { type: descriptor.type } : {}),
    };
    const reference = descriptor.variablesReference;
    if (reference <= 0 || depth >= maxDepth || budget <= 0 || pathRefs.has(reference)) {
      return node;
    }
    const childRefs = new Set(pathRefs);
    childRefs.add(reference);
    const childNodes: DapVariableNode[] = [];
    for (const child of await fetchDapVariables(host, reference)) {
      if (budget <= 0) {
        break;
      }
      childNodes.push(await expand(child, depth + 1, childRefs));
    }
    node.children = childNodes;
    return node;
  };

  for (const scope of scopes) {
    const childRefs = new Set<number>([scope.variablesReference]);
    const children =
      scope.variablesReference > 0 && budget > 0
        ? await fetchDapVariables(host, scope.variablesReference)
        : [];
    const childNodes: DapVariableNode[] = [];
    for (const child of children) {
      if (budget <= 0) {
        break;
      }
      childNodes.push(await expand(child, 1, childRefs));
    }
    nodes.push({
      name: scope.name,
      value: '',
      variablesReference: scope.variablesReference,
      ...(children.length > 0 ? { children: childNodes } : {}),
    });
  }
  return { scopes, nodes };
}

/** 发起表达式求值（缺省 repl 上下文） */
export async function evaluateDapExpression(
  host: DapEvalHost,
  input: { expression: string; frameId?: number; context?: string },
): Promise<DapEvaluationResult> {
  const response = await host.request('evaluate', {
    expression: input.expression,
    context: input.context ?? 'repl',
    ...(input.frameId !== undefined ? { frameId: input.frameId } : {}),
  });
  const body = response.body ?? {};
  const type = asString(body.type);
  const variablesReference = asNumber(body.variablesReference);
  return {
    result: asString(body.result) ?? '',
    ...(type ? { type } : {}),
    ...(variablesReference !== undefined ? { variablesReference } : {}),
  };
}

/** 渲染单个变量（带类型时输出「名称: 类型 = 值」） */
export function renderDapVariable(node: { name: string; value: string; type?: string }): string {
  return node.type ? `${node.name}: ${node.type} = ${node.value}` : `${node.name} = ${node.value}`;
}

/** 渲染变量树（作用域顶格、子级按层缩进） */
export function renderDapVariableTree(tree: DapVariableTree): string {
  const lines: string[] = [];

  /** 递归渲染节点层级 */
  const walk = (children: DapVariableNode[], depth: number): void => {
    for (const child of children) {
      lines.push(`${'  '.repeat(depth)}${renderDapVariable(child)}`);
      if (child.children) {
        walk(child.children, depth + 1);
      }
    }
  };

  for (const node of tree.nodes) {
    lines.push(node.name);
    if (node.children) {
      walk(node.children, 1);
    }
  }
  return lines.join('\n');
}
