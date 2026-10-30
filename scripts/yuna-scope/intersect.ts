// 引入 postcss 用于解析选择器并拆分选择器列表
import postcss from 'postcss';
// 引入 postcss 的规则与 at-rule 类型
import type { AtRule, Rule } from 'postcss';

// 判断选择器是否以作用域前缀开头
const SCOPED_SELECTOR_PATTERN = /^\.yuna-scope(?=$|[\s>+~.:[#])/;
// 作用域类名本体，不参与相交比较
const SCOPE_CLASS_NAME = 'yuna-scope';
// 匹配选择器文本中的类名 token
const CLASS_TOKEN_PATTERN = /\.(-?[_a-zA-Z][\w-]*)/g;
// 匹配属性选择器片段
const ATTRIBUTE_SELECTOR_PATTERN = /\[[^\]]*\]/g;
// 匹配双引号或单引号包裹的文本
const QUOTED_TEXT_PATTERN = /"[^"]*"|'[^']*'/g;
// 关键帧 at-rule 名称后缀
const KEYFRAMES_SUFFIX = 'keyframes';
// 忽略容器 at-rule 名称
const IGNORED_CONTAINER_NAME = 'font-face';

// 冲突条目
export interface ConflictEntry {
  // 命中的选择器文本，形如 `.active`
  selector: string;
  // 冲突来源：宿主样式或工具类
  source: 'host' | 'tailwind';
}

// 判断规则是否位于关键帧或字体声明内部
function isInsideIgnoredContainer(rule: Rule): boolean {
  // 从当前规则向上遍历祖先节点
  let parent = rule.parent;
  // 逐层向上直到根节点
  while (parent && parent.type !== 'root') {
    // 仅检查 at-rule 祖先
    if (parent.type === 'atrule') {
      // 取小写 at-rule 名称
      const name = (parent as AtRule).name.toLowerCase();
      // 关键帧与字体声明内部不参与泄漏判定
      if (name === IGNORED_CONTAINER_NAME || name.endsWith(KEYFRAMES_SUFFIX)) {
        return true;
      }
    }
    // 继续向上
    parent = parent.parent;
  }
  // 未命中忽略容器
  return false;
}

// 提取选择器中的类名集合
function collectClassTokens(selector: string): Set<string> {
  // 去除属性选择器与引号内容，避免将属性值误判为类名
  const cleaned = selector
    .replace(ATTRIBUTE_SELECTOR_PATTERN, ' ')
    .replace(QUOTED_TEXT_PATTERN, ' ');
  // 类名集合
  const tokens = new Set<string>();
  // 逐个匹配类名 token
  for (const match of cleaned.matchAll(CLASS_TOKEN_PATTERN)) {
    // 取类名本体
    const name = match[1];
    // 跳过作用域类名本身
    if (name === SCOPE_CLASS_NAME) {
      continue;
    }
    // 收集类名
    tokens.add(name);
  }
  // 返回类名集合
  return tokens;
}

// 收集作用域产物中出现的全部类名
function collectScopedClassTokens(scopedCss: string): Set<string> {
  // 解析作用域产物
  const root = postcss.parse(scopedCss);
  // 汇总类名集合
  const tokens = new Set<string>();
  // 遍历全部规则
  root.walkRules((rule) => {
    // 逐条选择器收集类名
    for (const selector of postcss.list.comma(rule.selector)) {
      // 合并当前选择器的类名
      for (const token of collectClassTokens(selector)) {
        tokens.add(token);
      }
    }
  });
  // 返回汇总结果
  return tokens;
}

// 对外暴露的入站污染检测入口
export function findConflicts(
  scopedCss: string,
  hostCss: string,
  utilityClasses: string[] = [],
): ConflictEntry[] {
  // 作用域产物中的类名集合
  const scopedTokens = collectScopedClassTokens(scopedCss);
  // 冲突结果，保持发现顺序
  const conflicts: ConflictEntry[] = [];
  // 已输出的 host 类名
  const hostSeen = new Set<string>();
  // 已输出的 tailwind 类名
  const utilitySeen = new Set<string>();
  // 解析宿主样式
  const hostRoot = postcss.parse(hostCss);
  // 遍历宿主规则
  hostRoot.walkRules((rule) => {
    // 逐条选择器判定
    for (const selector of postcss.list.comma(rule.selector)) {
      // 去除首尾空白
      const trimmed = selector.trim();
      // 已作用域化的宿主选择器不参与入站判定
      if (trimmed === '' || SCOPED_SELECTOR_PATTERN.test(trimmed)) {
        continue;
      }
      // 逐个比对宿主类名
      for (const token of collectClassTokens(trimmed)) {
        // 未与 yuna 类名相交或已输出时跳过
        if (!scopedTokens.has(token) || hostSeen.has(token)) {
          continue;
        }
        // 记录已输出类名
        hostSeen.add(token);
        // 输出 host 冲突
        conflicts.push({ selector: `.${token}`, source: 'host' });
      }
    }
  });
  // 逐个比对工具类
  for (const utility of utilityClasses) {
    // 规整类名，兼容带点号写法
    const name = utility.trim().replace(/^\./, '');
    // 空类名、作用域类名与重复项跳过
    if (name === '' || name === SCOPE_CLASS_NAME || utilitySeen.has(name)) {
      continue;
    }
    // 未与 yuna 类名相交时跳过
    if (!scopedTokens.has(name)) {
      continue;
    }
    // 记录已输出类名
    utilitySeen.add(name);
    // 输出 tailwind 冲突
    conflicts.push({ selector: `.${name}`, source: 'tailwind' });
  }
  // 返回冲突清单
  return conflicts;
}

// 对外暴露的出站泄漏检测入口
export function findLeaks(scopedCss: string): string[] {
  // 解析作用域产物
  const root = postcss.parse(scopedCss);
  // 泄漏选择器列表
  const leaks: string[] = [];
  // 遍历全部规则
  root.walkRules((rule) => {
    // 关键帧与字体声明内部不判泄漏
    if (isInsideIgnoredContainer(rule)) {
      return;
    }
    // 逐条选择器判定
    for (const selector of postcss.list.comma(rule.selector)) {
      // 去除首尾空白
      const trimmed = selector.trim();
      // 空选择器跳过
      if (trimmed === '') {
        continue;
      }
      // 已作用域化的选择器不算泄漏
      if (SCOPED_SELECTOR_PATTERN.test(trimmed)) {
        continue;
      }
      // 记录泄漏选择器
      leaks.push(trimmed);
    }
  });
  // 返回泄漏清单
  return leaks;
}
