// info edgeViewFrameInspector：单 frame 元素检查（对齐 VS Code browserViewFrameInspector 职责，零旧代码）
// info 定位：对一个 CDP 会话所辖的单 frame 执行 DOM/CSS/Overlay 域检查，
// info 提取节点数据（outerHTML/CSS 压缩文本/尺寸/祖先链），供 elementContext 与拾取复用。
// info 跨 frame 编排（preload token ↔ session 绑定）由 edgeViewInspector 负责。

import {
  EdgeIElementData,
  EdgeIElementAncestor,
} from './types';
import {
  compressCssText,
  collectCssVariables,
  markUserAgentValues,
  filterInheritableDeclarations,
} from './cssCompressor';

// info 关键计算属性（参与 computedStyles 输出）
const KEY_COMPUTED_PROPERTIES = new Set([
  'display',
  'position',
  'visibility',
  'overflow',
  'opacity',
  'z-index',
  'width',
  'height',
  'margin',
  'padding',
  'background-color',
  'color',
  'font-size',
  'background',
  'border',
]);

// info CDP 节点模型（最小字段）
interface CdpNode {
  nodeId?: number;
  backendNodeId?: number;
  nodeType?: number;
  localName?: string;
  attributes?: string[];
  children?: CdpNode[];
  pseudoElements?: CdpNode[];
  parentId?: number;
}

// info 盒模型（content/margin 为 8 坐标数组）
interface CdpBoxModel {
  content: number[];
  margin: number[];
}

// info CDP 匹配样式源
interface CdpMatchingRuleSource {
  origin?: 'user-agent' | 'author' | 'injected' | 'regular';
}
interface CdpMatchingRule {
  rule?: {
    selectorList?: { selectors?: { text?: string }[] };
    declarations?: { name: string; value: string }[];
  };
  matchedSelectors?: string[] | null;
  origin?: CdpMatchingRuleSource['origin'];
}

// info 指令入口：{ backendNodeId } 或 { objectId } 二选一
export type EdgeNodeTarget =
  | { readonly backendNodeId: number }
  | { readonly objectId: string };

// info 单 frame 检查依赖：一个可执行 CDP 命令的会话
export interface EdgeFrameInspectorDeps {
  // info 发送 CDP DOM/CSS/Overlay 域命令（method/params → 响应）
  sendCommand(method: string, params?: unknown): Promise<unknown>;
  // info 订阅 CDP 事件（DOM.setChildNodes 等）
  onEvent?(listener: (method: string, params: unknown) => void): void;
}

// info 单 frame 元素检查器
export class EdgeViewFrameInspector {
  private readonly deps: EdgeFrameInspectorDeps;
  private readonly discoveredNodesByNodeId = new Map<number, CdpNode>();
  private disposed = false;

  constructor(deps: EdgeFrameInspectorDeps) {
    this.deps = deps;
    // info 监听 DOM.setChildNodes 重建节点祖先链
    this.deps.onEvent?.((method, params) => {
      if (method !== 'DOM.setChildNodes') {
        return;
      }
      // info setChildNodes 事件自身携带父节点 parentId（节点对象内不冗余），
      // info fix：此前忽略 parentId 导致事件树登记的节点无父链，祖先链常只含元素自身
      const { parentId, nodes } = params as { parentId?: number; nodes?: CdpNode[] };
      for (const node of nodes ?? []) {
        this.ingestNode(parentId !== undefined ? { ...node, parentId } : node);
      }
    });
  }

  // info 登记节点及其子节点/伪元素，记录父节点关系（递归登记子节点，支持完整内联树）
  // info 子/伪元素 nodeId 为 CDP 返回的不可信数据，缺失时跳过，避免以 undefined 作 Map 键
  private ingestNode(node: CdpNode): void {
    if (node.nodeId !== undefined) {
      this.discoveredNodesByNodeId.set(node.nodeId, node);
    }
    for (const child of node.children ?? []) {
      // info 递归登记孙辈（携带 parentId：getDocument depth:-1 返回完整内联树，
      // info 若以原始 child 递归会覆盖上面刚登记的父链，祖先链仍只含元素自身）
      this.ingestNode(child.nodeId !== undefined ? { ...child, parentId: node.nodeId } : child);
    }
    for (const pseudo of node.pseudoElements ?? []) {
      if (pseudo.nodeId !== undefined) {
        this.discoveredNodesByNodeId.set(pseudo.nodeId, { ...pseudo, parentId: node.nodeId });
      }
    }
  }

  // info 获取文档根并登记完整内联树（DOM.getDocument depth:-1）
  // info @returns 文档根节点（含 nodeId 供 querySelector 使用）
  async getDocument(): Promise<CdpNode | undefined> {
    const { root } = (await this.deps.sendCommand('DOM.getDocument', {
      depth: -1,
      pierce: true,
    })) as { root?: CdpNode };
    if (root?.nodeId !== undefined) {
      this.ingestNode(root);
    }
    return root;
  }

  // info 在当前 frame 内按 CSS 选择器定位元素，返回可提取的节点目标
  // info @param selector CSS 选择器（支持 aria-ref 等任何合法选择器）
  // info @returns 定位成功返回 { backendNodeId }，未命中返回 undefined
  async findSelector(selector: string): Promise<EdgeNodeTarget | undefined> {
    const root = await this.getDocument();
    if (!root?.nodeId) {
      return undefined;
    }
    const { nodeId } = (await this.deps.sendCommand('DOM.querySelector', {
      nodeId: root.nodeId,
      selector,
    })) as { nodeId?: number };
    if (nodeId === undefined || nodeId === 0) {
      return undefined;
    }
    // info 取渲染实体的后端节点 ID 作为可提取目标
    const { node } = (await this.deps.sendCommand('DOM.describeNode', {
      nodeId,
      depth: -1,
      pierce: true,
    })) as { node?: { backendNodeId?: number } };
    if (node?.backendNodeId !== undefined) {
      return { backendNodeId: node.backendNodeId };
    }
    return undefined;
  }

  // info 定位节点（backendNodeId 或 objectId → 节点模型）
  async describeNode(target: EdgeNodeTarget): Promise<CdpNode> {
    const { node } = (await this.deps.sendCommand('DOM.describeNode', {
      ...target,
      pierce: true,
      depth: -1,
    })) as { node?: CdpNode };
    if (!node) {
      throw new Error('Failed to describe node.');
    }
    return node;
  }

  // info 获取节点盒模型（尺寸/位置）
  async getBoxModel(nodeId: number): Promise<CdpBoxModel> {
    const { model } = (await this.deps.sendCommand('DOM.getBoxModel', { nodeId })) as {
      model?: CdpBoxModel;
    };
    if (!model) {
      throw new Error('Failed to get box model.');
    }
    return model;
  }

  // info 获取节点 outerHTML（截断 2KB）
  async getOuterHTML(nodeId: number): Promise<string> {
    const { outerHTML } = (await this.deps.sendCommand('DOM.getOuterHTML', { nodeId })) as {
      outerHTML?: string;
    };
    return (outerHTML ?? '').slice(0, 2048);
  }

  // info 获取节点匹配样式（压缩为纯文本 + 变量 + UA 标注）
  async getMatchedStylesForNode(nodeId: number): Promise<{
    cssText: string;
    referencedVars: string[];
    authorPropertyNames: string[];
    userAgentPropertyNames: string[];
  }> {
    const matched = (await this.deps.sendCommand('CSS.getMatchedStylesForNode', { nodeId })) as {
      matchedCSSRules?: CdpMatchingRule[];
      inherited?: { matchedCSSRules?: CdpMatchingRule[] }[];
      cssVariables?: { name: string }[];
    };
    const referencedVars = new Set<string>();
    const authorPropertyNames = new Set<string>();
    const userAgentPropertyNames = new Set<string>();
    const blocks: string[] = [];

    // info author / 常规来源规则
    for (const rule of matched.matchedCSSRules ?? []) {
      const declarationText = this.ruleDeclarationsAsText(rule);
      const cssText = compressCssText(declarationText);
      if (!cssText) {
        continue;
      }
      const selector = this.ruleSelector(rule);
      if (rule.origin === 'user-agent') {
        // info UA 规则仅收集属性名（供 resolved 标注）
        for (const { name } of this.ruleDeclarationList(rule)) {
          userAgentPropertyNames.add(name);
        }
      } else {
        for (const { name } of this.ruleDeclarationList(rule)) {
          authorPropertyNames.add(name);
        }
        // info 作者规则保留样式（压缩后输出）
        blocks.push(`${selector}{${cssText}}`);
      }
      for (const variable of collectCssVariables(cssText)) {
        referencedVars.add(variable);
      }
    }

    // info inherited 块（仅可继承属性）
    for (const inherited of matched.inherited ?? []) {
      for (const rule of inherited.matchedCSSRules ?? []) {
        const declarationText = this.ruleDeclarationsAsText(rule);
        const inheritedCss = filterInheritableDeclarations(declarationText);
        if (!inheritedCss) {
          continue;
        }
        for (const { name } of this.ruleDeclarationList(rule)) {
          authorPropertyNames.add(name);
        }
        const selector = this.ruleSelector(rule);
        blocks.push(`${selector}{${compressCssText(inheritedCss)}}`);
        for (const variable of collectCssVariables(inheritedCss)) {
          referencedVars.add(variable);
        }
      }
    }

    return {
      cssText: blocks.join(' '),
      referencedVars: Array.from(referencedVars),
      authorPropertyNames: Array.from(authorPropertyNames),
      userAgentPropertyNames: Array.from(userAgentPropertyNames),
    };
  }

  // info 获取节点计算样式（对象形式）
  async getComputedStyleForNode(nodeId: number): Promise<Array<{ name: string; value: string }>> {
    const { computedStyle } = (await this.deps.sendCommand('CSS.getComputedStyleForNode', {
      nodeId,
    })) as { computedStyle?: Array<{ name: string; value: string }> };
    return computedStyle ?? [];
  }

  // info 重置 child-nodes 监听（导航后干净状态）
  reset(): void {
    this.discoveredNodesByNodeId.clear();
  }

  // info 提取完整节点数据（对齐 VS Code extractNodeData 流程）
  // info @param target 定位入口：backendNodeId 或 objectId
  async extractNodeData(target: EdgeNodeTarget): Promise<EdgeIElementData> {
    await this.getDocument();
    const node = await this.describeNode(target);

    let nodeId = node.nodeId;
    if (nodeId === undefined && node.backendNodeId !== undefined) {
      const { nodeIds } = (await this.deps.sendCommand('DOM.pushNodesByBackendIdsToFrontend', {
        backendNodeIds: [node.backendNodeId],
      })) as { nodeIds?: number[] };
      if (!nodeIds?.length) {
        throw new Error('Failed to get node ID.');
      }
      nodeId = nodeIds[0];
    }
    if (nodeId === undefined) {
      throw new Error('Failed to get node ID.');
    }

    // info bounds
    const model = await this.getBoxModel(nodeId);
    const content = model.content;
    const margin = model.margin;
    const x = Math.min(margin[0], content[0]);
    const y = Math.min(margin[1], content[1]);
    const width = Math.max(margin[2] - margin[0], content[2] - content[0]);
    const height = Math.max(margin[5] - margin[1], content[5] - content[1]);

    // info matched styles + compress
    const styles = await this.getMatchedStylesForNode(nodeId);
    const outerHTML = await this.getOuterHTML(nodeId);
    const attributes = attributeArrayToRecord(node.attributes ?? []);

    // info ancestors（根据 setChildNodes 记录重建链）
    const ancestors: EdgeIElementAncestor[] = [];
    let currentNode: CdpNode | undefined = this.discoveredNodesByNodeId.get(nodeId) ?? node;
    while (currentNode) {
      const attrs = attributeArrayToRecord(currentNode.attributes ?? []);
      ancestors.unshift({
        tagName: currentNode.localName ?? '',
        id: attrs.id,
        classNames: attrs.class?.trim().split(/\s+/).filter(Boolean),
      });
      currentNode = currentNode.parentId !== undefined
        ? this.discoveredNodesByNodeId.get(currentNode.parentId)
        : undefined;
    }

    // info computed styles + resolved + css vars
    let computedStyleText = styles.cssText;
    const computedStyles: Record<string, string> = {};
    const resolvedMap = new Map<string, string>();
    const varLines: string[] = [];
    try {
      const computed = await this.getComputedStyleForNode(nodeId);
      for (const prop of computed) {
        if (!prop.name || typeof prop.value !== 'string') {
          continue;
        }
        if (styles.referencedVars.includes(prop.name) || KEY_COMPUTED_PROPERTIES.has(prop.name)) {
          computedStyles[prop.name] = prop.value;
        }
        if (styles.authorPropertyNames.includes(prop.name)) {
          resolvedMap.set(prop.name, prop.value);
        } else if (styles.userAgentPropertyNames.includes(prop.name)) {
          resolvedMap.set(prop.name, markUserAgentValues(`${prop.name}: ${prop.value}`).replace(' /*UA*/;', ''));
        }
        if (styles.referencedVars.includes(prop.name)) {
          varLines.push(`${prop.name}: ${prop.value};`);
        }
      }
      const resolvedLines = Array.from(resolvedMap.entries()).map(([name, value]) => `${name}: ${value};`);
      if (resolvedLines.length > 0) {
        computedStyleText += `\n\n/* Resolved values */\n${resolvedLines.join('\n')}`;
      }
      if (varLines.length > 0) {
        computedStyleText += `\n\n/* CSS variables */\n${varLines.join('\n')}`;
      }
    } catch {
      /* computed 失败不回退整条检查 */
    }

    return {
      outerHTML,
      computedStyle: computedStyleText,
      computedStyles,
      bounds: { x, y, width, height },
      ancestors,
      attributes,
      hidden: attributes['aria-hidden'] === 'true' || computedStyles.display === 'none',
    };
  }

  // info 释放
  dispose(): void {
    this.disposed = true;
    this.discoveredNodesByNodeId.clear();
  }

  // info 规则声明集合
  private ruleDeclarationList(rule: CdpMatchingRule): { name: string; value: string }[] {
    return rule.rule?.declarations ?? [];
  }

  // info 规则声明文本（name: value;...）
  private ruleDeclarationsAsText(rule: CdpMatchingRule): string {
    return this.ruleDeclarationList(rule)
      .map((d) => `${d.name}: ${d.value};`)
      .join(' ');
  }

  // info 规则选择器文本
  private ruleSelector(rule: CdpMatchingRule): string {
    const text = rule.rule?.selectorList?.selectors?.map((s) => s.text ?? '').join(', ');
    return text || '*';
  }
}

// info CDP attribute 数组 → 记录
function attributeArrayToRecord(attributes: readonly string[]): Record<string, string> {
  const record: Record<string, string> = {};
  for (let i = 0; i + 1 < attributes.length; i += 2) {
    record[attributes[i]] = attributes[i + 1];
  }
  return record;
}

// info keyComputedProperties 导出（供测试/外部比对）
export function isKeyComputedProperty(name: string): boolean {
  return KEY_COMPUTED_PROPERTIES.has(name);
}