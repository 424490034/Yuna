// info cssCompressor 纯函数：将 CDP CSS matched styles 的 cssText 压缩为面向 LLM 的紧凑表达。
// info 对齐 VS Code browserView cssHelpers 的表达式与注释规范，含 box 简写 1-4 值合并、
// info 全零默认值丢弃、background 折叠、border 四边统一合并、var(--x) 收集、UA 值标注、可继承属性过滤。
// info 本文件为纯函数、无副作用，供 elementContext/Task 15 做样式压缩与调用。

// ---------------------------------------------------------------------------
// info 常量
// ---------------------------------------------------------------------------

// info 可继承属性集合：用于 inherited 块过滤，仅保留会向下传递的样式
const inheritableCSSProperties = new Set([
  'color', 'cursor', 'direction', 'font', 'font-family', 'font-feature-settings',
  'font-kerning', 'font-size', 'font-size-adjust', 'font-stretch', 'font-style',
  'font-variant', 'font-weight', 'letter-spacing', 'line-height', 'list-style',
  'list-style-image', 'list-style-position', 'list-style-type', 'orphans',
  'overflow-wrap', 'quotes', 'tab-size', 'text-align', 'text-align-last',
  'text-indent', 'text-transform', 'visibility', 'white-space', 'widows',
  'word-break', 'word-spacing', 'writing-mode',
]);

// info var(--name) 引用正则（仅匹配 var() 括号内首段变量名）
const varReferenceRegex = /var\(\s*(--[a-zA-Z0-9_-]+)/g;

// info box 简写属性：支持 1-4 值合并
const boxShorthandProps = new Set(['margin', 'padding', 'border-radius']);

// info border 四边值分组：宽度/样式/颜色可折叠为 border-* 简写（顺序 T R B L）
const borderSideGroups: Record<string, readonly string[]> = {
  'border-width': ['border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width'],
  'border-style': ['border-top-style', 'border-right-style', 'border-bottom-style', 'border-left-style'],
  'border-color': ['border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color'],
};

// ---------------------------------------------------------------------------
// info 内部工具
// ---------------------------------------------------------------------------

// info 判断一段值是否为全零默认（0 / 0 0 / 0 0 0 / 0 0 0 0），全零时按默认值丢弃
function isAllZero(value: string): boolean {
  const tokens = value.split(/\s+/).filter((token) => token.length > 0);
  return tokens.length > 0 && tokens.every((token) => token === '0');
}

// ---------------------------------------------------------------------------
// info 导出函数
// ---------------------------------------------------------------------------

// info 按顶层逗号安全分割（括号嵌套内容保持完整，如 translate(10px, 5px)）
// info @param text 待分割的 CSS 值列表
// info @returns 分割后的条目数组（已 trim 且丢弃空尾项）
export function splitCommaList(text: string): string[] {
  const items: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '(') {
      depth++;
    } else if (ch === ')') {
      depth--;
    } else if (ch === ',' && depth === 0) {
      items.push(text.substring(start, i).trim());
      start = i + 1;
    }
  }
  items.push(text.substring(start).trim());
  return items.filter((item) => item.length > 0);
}

// info 将 box 简写的 4 个值按 CSS 1-4 值语法合并为紧凑声明
// info @param prop 简写属性名（margin/padding/border-radius）
// info @param values T R B L 顺序的四边值
// info @returns 合并后的完整声明文本（含分号，如 'margin: 10px;'）
export function mergeBoxShorthand(prop: string, values: readonly string[]): string {
  const [top, right, bottom, left] = values;
  let collapsed: string;
  if (top === right && right === bottom && bottom === left) {
    collapsed = top;
  } else if (top === bottom && right === left) {
    collapsed = `${top} ${right}`;
  } else if (right === left) {
    collapsed = `${top} ${right} ${bottom}`;
  } else {
    collapsed = values.join(' ');
  }
  return `${prop}: ${collapsed};`;
}

// info 压缩一段 CSS 声明文本：box 合并、全零丢弃、border 统一合并、background 折叠
// info @param cssText 原始声明文本（可能含分号分隔的多条声明）
// info @returns 压缩后的声明文本（以空格连接，每条以分号结尾）
export function compressCssText(cssText: string): string {
  const declarations = cssText.split(';').map((decl) => decl.trim()).filter((decl) => decl.length > 0);
  const borderSides = new Map<string, Map<string, string>>();
  const remaining: string[] = [];

  for (const decl of declarations) {
    const colonIdx = decl.indexOf(':');
    if (colonIdx === -1) {
      continue;
    }
    const prop = decl.substring(0, colonIdx).trim();
    const value = decl.substring(colonIdx + 1).trim();

    // box 简写：按 1-4 值语法合并，全零默认丢弃
    if (boxShorthandProps.has(prop)) {
      const tokens = value.split(/\s+/).filter((token) => token.length > 0);
      if (tokens.length === 0 || isAllZero(tokens.join(' '))) {
        continue;
      }
      if (tokens.length === 4) {
        remaining.push(mergeBoxShorthand(prop, tokens));
      } else {
        remaining.push(`${prop}: ${value};`);
      }
      continue;
    }

    // border 四边分组：先收集，待四条齐全后统一折叠
    const groupKey = Object.keys(borderSideGroups).find((key) => borderSideGroups[key].includes(prop));
    if (groupKey !== undefined) {
      let sides = borderSides.get(groupKey);
      if (sides === undefined) {
        sides = new Map<string, string>();
        borderSides.set(groupKey, sides);
      }
      sides.set(prop, value);
      continue;
    }

    // background 折叠：单一背景色折叠为 background 简写
    if (prop === 'background-color') {
      remaining.push(`background: ${value};`);
      continue;
    }

    // 其余声明原样保留
    remaining.push(`${prop}: ${value};`);
  }

  // 折叠 border 四边分组
  for (const [groupKey, sides] of borderSides) {
    const longhands = borderSideGroups[groupKey];
    const values = longhands.map((side) => sides.get(side));
    if (!values.every((val) => val !== undefined)) {
      continue;
    }
    if (values.every((val) => val === values[0])) {
      remaining.push(`${groupKey}: ${values[0]};`);
    } else {
      remaining.push(mergeBoxShorthand(groupKey, values as string[]));
    }
  }

  return remaining.join(' ');
}

// info 收集文本中引用的 CSS 变量名（保序去重）
// info @param text 含 var() 引用的文本
// info @returns 变量名数组（如 ['--primary']）
export function collectCssVariables(text: string): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const match of text.matchAll(varReferenceRegex)) {
    const name = match[1];
    if (!seen.has(name)) {
      seen.add(name);
      result.push(name);
    }
  }
  return result;
}

// info 为每条声明的值追加 UA 来源标注 /*UA*/
// info @param css 声明文本
// info @returns 每条值追加 /*UA*/ 的声明文本
export function markUserAgentValues(css: string): string {
  const declarations = css.split(';').map((decl) => decl.trim()).filter((decl) => decl.length > 0);
  return declarations.map((decl) => `${decl} /*UA*/;`).join(' ');
}

// info 仅保留可继承属性声明（用于 inherited 块过滤）
// info @param cssText 声明文本
// info @returns 筛选后的声明文本；无匹配项时返回 undefined
export function filterInheritableDeclarations(cssText: string): string | undefined {
  const declarations = cssText.split(';').map((decl) => decl.trim()).filter((decl) => decl.length > 0);
  const filtered = declarations.filter((decl) => {
    const colonIdx = decl.indexOf(':');
    if (colonIdx === -1) {
      return false;
    }
    return inheritableCSSProperties.has(decl.substring(0, colonIdx).trim());
  });
  return filtered.length > 0 ? filtered.map((decl) => `${decl};`).join(' ') : undefined;
}