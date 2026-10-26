// 引入 postcss 解析与序列化能力
import postcss from 'postcss';
// 引入 postcss 的 AtRule 类型
import type { AtRule, Rule } from 'postcss';

// 作用域选择器前缀
const SCOPE_PREFIX = '.yuna-scope';
// 判断选择器是否已带作用域前缀
const SCOPED_SELECTOR_PATTERN = /^\.yuna-scope(?=$|[\s>+~.:[#])/;
// 匹配 :root token，排除 :rooted 之类标识
const ROOT_TOKEN_PATTERN = /:root(?![a-zA-Z0-9_-])/g;
// 匹配 html/body 祖先 token
const ROOT_TAG_PATTERN = /(^|[\s>+~])(html|body)(?![a-zA-Z0-9_-])/g;
// 匹配函数型伪类，出现时不再视为根级重置
const FUNCTIONAL_PSEUDO_PATTERN = /:[a-zA-Z-]+\(/;
// 匹配根级元素上的伪元素并剥离
const ROOT_PSEUDO_PATTERN = /::?(?:before|after|selection|placeholder|backdrop|marker|first-line|first-letter)\b/g;
// 根级重置允许出现的简单 token
const RESET_TOKENS = new Set(['*', 'html', 'body']);

// 选择器统计指标
export interface SelectorStats {
  // 处理过的选择器总数
  total: number;
  // 新增作用域前缀的选择器数
  prefixed: number;
  // 被整条丢弃的重置规则数
  dropped: number;
  // :root 被替换的次数
  rootVarRewrites: number;
}

// 改写结果
export interface TransformResult {
  // 改写后的 CSS 文本
  css: string;
  // 改写过程统计
  stats: SelectorStats;
}

// 判断规则是否位于关键帧或字体声明内部
function isInsideSkippedContainer(rule: Rule): boolean {
  // 从当前规则向上遍历祖先节点
  let parent = rule.parent;
  // 逐层向上检查
  while (parent) {
    // 命中根节点时结束
    if (parent.type === 'root') {
      return false;
    }
    // 仅检查 at-rule 祖先
    if (parent.type === 'atrule') {
      // 取小写 at-rule 名称
      const name = (parent as AtRule).name.toLowerCase();
      // 关键帧与字体声明内部不做改写
      if (name === 'font-face' || name.endsWith('keyframes')) {
        return true;
      }
    }
    // 继续向上
    parent = parent.parent;
  }
  // 未命中跳过容器
  return false;
}

// 按顶层逗号拆分选择器列表，保留函数与属性中的逗号
function splitSelectors(selector: string): string[] {
  // 拆分结果
  const selectors: string[] = [];
  // 当前累积片段
  let current = '';
  // 括号嵌套深度
  let depth = 0;
  // 当前引号字符
  let quote = '';
  // 逐字符扫描
  for (const char of selector) {
    // 引号内部原样保留
    if (quote) {
      current += char;
      // 遇到成对引号则退出引号状态
      if (char === quote) {
        quote = '';
      }
      continue;
    }
    // 记录引号起点
    if (char === '"' || char === "'") {
      quote = char;
      current += char;
      continue;
    }
    // 进入括号或属性选择器
    if (char === '(' || char === '[') {
      depth += 1;
    }
    // 退出括号或属性选择器
    if (char === ')' || char === ']') {
      depth = Math.max(0, depth - 1);
    }
    // 顶层逗号作为分隔符
    if (char === ',' && depth === 0) {
      selectors.push(current);
      current = '';
      continue;
    }
    // 累积当前字符
    current += char;
  }
  // 收尾最后一个片段
  if (current.trim() !== '' || selectors.length === 0) {
    selectors.push(current);
  }
  // 返回拆分结果
  return selectors;
}

// 判断选择器是否仅为根级重置
function isRootResetSelector(selector: string): boolean {
  // 函数型伪类意味着存在具体结构，不按重置处理
  if (FUNCTIONAL_PSEUDO_PATTERN.test(selector)) {
    return false;
  }
  // 仅剥离伪元素，保留属性选择器参与判定
  const stripped = selector.replace(ROOT_PSEUDO_PATTERN, '');
  // 剩余内容仍含具体选择器标记时不视为重置
  if (/[.#:()]/.test(stripped)) {
    return false;
  }
  // 提取 token
  const tokens = stripped.split(/[\s>+~]+/).filter(Boolean);
  // 无 token 时无法确认为根级重置，按普通选择器处理
  if (tokens.length === 0) {
    return false;
  }
  // 是否至少存在一个根级元素 token
  let hasElementToken = false;
  // 逐个检查 token 的基础元素部分
  for (const token of tokens) {
    // 剥离属性后得到基础元素
    const base = token.replace(/\[[^\]]*\]/g, '');
    // 纯属性选择器不属于根级重置
    if (base === '') {
      return false;
    }
    // 出现非根级元素时不视为重置
    if (!RESET_TOKENS.has(base)) {
      return false;
    }
    // 记录已出现根级元素
    hasElementToken = true;
  }
  // 仅在存在根级元素 token 时才允许丢弃
  return hasElementToken;
}

// 改写单个选择器的 :root、html、body token 并补齐作用域前缀
function rewriteSelector(selector: string, stats: SelectorStats): string {
  // 先统计 :root 出现次数
  const rootMatches = selector.match(ROOT_TOKEN_PATTERN);
  // 累计 :root 改写次数
  if (rootMatches) {
    stats.rootVarRewrites += rootMatches.length;
  }
  // 把 :root token 替换为作用域选择器
  let output = selector.replace(ROOT_TOKEN_PATTERN, SCOPE_PREFIX);
  // 把 html/body 祖先 token 改写为作用域选择器
  output = output.replace(
    ROOT_TAG_PATTERN,
    (_match, lead: string) => `${lead}${SCOPE_PREFIX}`,
  );
  // 已带作用域前缀时不再重复添加
  if (SCOPED_SELECTOR_PATTERN.test(output)) {
    return output;
  }
  // 普通选择器补齐作用域前缀
  stats.prefixed += 1;
  // 返回前缀化结果
  return `${SCOPE_PREFIX} ${output}`;
}

// 处理单条样式规则
function transformRule(rule: Rule, stats: SelectorStats): void {
  // 拆分规则的选择器列表
  const selectors = splitSelectors(rule.selector);
  // 保留的选择器
  const kept: string[] = [];
  // 是否出现被丢弃的选择器
  let droppedAny = false;
  // 逐个处理选择器
  for (const selector of selectors) {
    // 跳过空白选择器
    if (selector.trim() === '') {
      continue;
    }
    // 累计选择器总数
    stats.total += 1;
    // 根级重置选择器直接丢弃
    if (isRootResetSelector(selector.trim())) {
      droppedAny = true;
      continue;
    }
    // 其余选择器执行改写
    kept.push(rewriteSelector(selector.trim(), stats));
  }
  // 全部选择器被丢弃时移除整条规则
  if (kept.length === 0) {
    rule.remove();
    // 仅在确实丢弃过选择器时计数
    if (droppedAny) {
      stats.dropped += 1;
    }
    return;
  }
  // 回写改写后的选择器列表
  rule.selector = kept.join(', ');
}

// 创建空的统计对象
function createStats(): SelectorStats {
  // 返回全零统计
  return { total: 0, prefixed: 0, dropped: 0, rootVarRewrites: 0 };
}

// 对外暴露的样式作用域改写入口
export function transformCss(source: string): TransformResult {
  // 初始化统计对象
  const stats = createStats();
  // 解析源码为 postcss 根节点
  const root = postcss.parse(source);
  // 遍历全部规则，递归覆盖 at-rule 内部
  root.walkRules((rule) => {
    // 关键帧与字体声明内部跳过
    if (isInsideSkippedContainer(rule)) {
      return;
    }
    // 处理当前规则
    transformRule(rule, stats);
  });
  // 返回改写文本与统计
  return { css: root.toString(), stats };
}
