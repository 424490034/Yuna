/**
 * Monaco NLS 伴生 Vite 插件集（配合 monaco-editor-nls-adapter 使用）
 *
 * 导出两个插件：
 * 1. createMonacoNlsAdapterEsmPlugin —— 适配器 CJS 模块 ESM 化
 * 2. createMonacoNlsBareCallPlugin —— Monaco 源码裸 localize 调用补齐
 *
 * 背景：monaco-editor-nls-adapter 2.x 的 index.js/lite.js/proxy.js 为 CJS 形态
 * （module.exports + require），但 package.json 将 module/exports.import 指向
 * 同一 CJS 文件（假 ESM）。该包在 optimizeDeps.exclude 列表中（汉化语言包按需
 * 裁剪需要源形态经由适配器插件改写），dev 下以源形态进入浏览器 ESM 环境时
 * 裸 require 直接抛 ReferenceError，且引导链（await import adapter → import App）
 * 被 void 吞错导致整页白屏。
 *
 * createMonacoNlsAdapterEsmPlugin 在适配器自身插件（语言包裁剪）之后执行，
 * 对三个 CJS 文件做确定性模式改写：
 * - 顶层 `const x = require('./y')` → `import * as x from './y'`
 * - `module.exports = {...}` → 具名 export（值为 require(...) 的 Node 专用属性跳过，
 *   含展开时追加 default export，shorthand 函数名直接具名导出）
 *
 * 消费面约定：应用侧 await import('monaco-editor-nls-adapter') 后直接访问
 * namespace.initAsync（具名导出保证命中）；monaco 源码 import { localize } from
 * '.../proxy' 由具名导出命中。
 */
import type { Plugin } from 'vite';

/** Monaco ESM 根路径特征（pnpm 虚拟存储下的物理路径同样包含该片段） */
const MONACO_ESM_ROOT = 'monaco-editor/esm';

/** 适配器重写后的 proxy 模块标识 */
const NLS_PROXY_SPECIFIER = 'monaco-editor-nls-adapter/proxy';

/** 真实 NLS 消息表模块（导出 getNLSMessages/getNLSLanguage） */
const NLS_MESSAGES_MODULE = 'monaco-editor/esm/vs/nls.messages.js';

/** 裸导入 localize/localize2 的语句（来源已被适配器重写为 proxy） */
const BARE_NLS_IMPORT_REGEX =
  /import\s*\{[^}]*\blocalize2?\b[^}]*\}\s*from\s*['"]monaco-editor-nls-adapter\/proxy['"]/;

/** getNLSMessages/getNLSLanguage 具名导入语句（proxy 未导出，需指回真实消息表模块） */
const GETNLS_IMPORT_REGEX =
  /import\s*\{[^}]*\bgetNLS(?:Messages|Language)\b[^}]*\}\s*from\s*['"]monaco-editor-nls-adapter\/proxy['"]/;

/** 裸调用匹配：前置不能是标识符字符、`.` 或 `$`，避免命中 nls.localize / _localize 等形态 */
const BARE_CALL_REGEX = /(?<![\w.$])localize2?\(/g;

/**
 * 从模块 id 中提取相对于 monaco esm 根的模块路径（如 vs/platform/actions/common/menuService）
 * @param id 带查询参数的模块 id
 * @returns 模块路径；无法提取时返回空字符串
 */
function extractMonacoModulePath(id: string): string {
  const normalizedId = id.split('?')[0].replaceAll('\\', '/');
  const rootIndex = normalizedId.lastIndexOf(MONACO_ESM_ROOT);
  if (rootIndex < 0) {
    return '';
  }
  const modulePath = normalizedId
    .slice(rootIndex + MONACO_ESM_ROOT.length + 1)
    .replace(/\.js$/, '');
  // 物理路径异常（包含 node_modules 说明根匹配错位）或为空时放弃注入
  if (!modulePath || modulePath.includes('node_modules')) {
    return '';
  }
  return modulePath;
}

/** 创建 Monaco NLS 裸调用补齐插件（必须在 monaco-editor-nls-adapter 的 vitePlugin 之后注册） */
export function createMonacoNlsBareCallPlugin(): Plugin {
  return {
    name: 'yuna:monaco-nls-bare-calls',
    enforce: 'pre',
    transform(code, id) {
      const normalizedId = id.split('?')[0].replaceAll('\\', '/');
      if (!normalizedId.includes(MONACO_ESM_ROOT)) {
        return undefined;
      }
      // 真实 nls 模块自身定义 localize 函数且无裸导入，直接跳过防止误改函数定义
      if (
        normalizedId.endsWith('/vs/nls.js') ||
        normalizedId.endsWith('/vs/nls.messages.js')
      ) {
        return undefined;
      }

      // 修复一：getNLS* 具名导入指回真实消息表模块
      if (GETNLS_IMPORT_REGEX.test(code)) {
        return {
          code: code.replace(
            GETNLS_IMPORT_REGEX,
            (statement: string): string =>
              statement.replace(NLS_PROXY_SPECIFIER, NLS_MESSAGES_MODULE),
          ),
          map: null,
        };
      }

      // 修复二：裸 localize/localize2 调用注入模块路径
      if (!BARE_NLS_IMPORT_REGEX.test(code)) {
        return undefined;
      }
      const modulePath = extractMonacoModulePath(id);
      if (!modulePath) {
        return undefined;
      }
      return {
        code: code.replace(BARE_CALL_REGEX, (call: string): string => `${call}'${modulePath}', `),
        map: null,
      };
    },
  };
}

/** 适配器包内需要 ESM 化的 CJS 文件（2.x 固定为这三个入口/中介） */
const ADAPTER_CJS_FILES = ['index.js', 'lite.js', 'proxy.js'];

/** 适配器包路径特征（pnpm 虚拟存储物理路径同样包含该片段） */
const ADAPTER_ROOT = 'monaco-editor-nls-adapter/';

/** 顶层单行 require 语句（仅匹配适配器文件内的确定性形态） */
const TOPLEVEL_REQUIRE_REGEX =
  /^(?:const|let|var)\s+([\w$]+)\s*=\s*require\((['"])(\.[^'"]*)\2\)\s*;?\s*$/m;

/**
 * 从对象字面量源码中按括号深度切分顶层成员（不处理字符串内逗号的转义场景，
 * 适配器三个文件的导出表均为纯标识符/成员表达式/require 调用，无该边界）
 */
function splitTopLevelMembers(source: string): string[] {
  const members: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of source) {
    if (ch === '{' || ch === '(' || ch === '[') {
      depth += 1;
    } else if (ch === '}' || ch === ')' || ch === ']') {
      depth -= 1;
    }
    if (ch === ',' && depth === 0) {
      members.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) {
    members.push(current.trim());
  }
  return members;
}

/**
 * 解析 module.exports 对象字面量并生成 ESM 导出代码
 * @returns {namedCode, hasSpread} 具名导出语句与是否需要 default 导出
 */
function buildNamedExports(objectSource: string): { namedCode: string; hasSpread: boolean } {
  const inner = objectSource.trim().replace(/^\{/, '').replace(/\}$/, '');
  const members = splitTopLevelMembers(inner).filter(Boolean);
  const namedSpecifiers: string[] = [];
  const aliasDecls: string[] = [];
  let hasSpread = false;
  let aliasIndex = 0;
  for (const member of members) {
    if (member.startsWith('...')) {
      hasSpread = true;
      continue;
    }
    const colonIndex = member.indexOf(':');
    // shorthand：属性即顶层声明的标识符，直接具名导出
    if (colonIndex < 0) {
      namedSpecifiers.push(member);
      continue;
    }
    const key = member.slice(0, colonIndex).trim().replace(/^['"]|['"]$/g, '');
    const value = member.slice(colonIndex + 1).trim();
    // Node 专用属性（require 注入的插件/加载器）不进入浏览器模块图
    if (value.startsWith('require(')) {
      continue;
    }
    // 值为与键同名的顶层标识符（如 init: init）时等价 shorthand，直接具名导出
    if (value === key) {
      namedSpecifiers.push(key);
      continue;
    }
    const alias = `__nls_exp_${aliasIndex}`;
    aliasIndex += 1;
    aliasDecls.push(`const ${alias} = ${value};`);
    namedSpecifiers.push(`${alias} as ${key}`);
  }
  const namedCode = [
    ...aliasDecls,
    namedSpecifiers.length ? `export { ${namedSpecifiers.join(', ')} };` : '',
  ]
    .filter(Boolean)
    .join('\n');
  return { namedCode, hasSpread };
}

/**
 * 将适配器 CJS 源码改写为 ESM（模式化确定性改写，非通用 CJS 转换器）
 * @returns 改写后的代码；形态不匹配时返回 null（调用方 fail-open 维持原状）
 */
function transformAdapterCjsToEsm(code: string): string | null {
  let out = code.replace(TOPLEVEL_REQUIRE_REGEX, (_m, local: string, _q: string, spec: string) =>
    [`import * as ${local} from '${spec}';`].join('')
  );
  const exportIndex = out.search(/(^|\n)\s*module\.exports\s*=\s*\{/);
  if (exportIndex < 0) {
    return null;
  }
  const braceStart = out.indexOf('{', exportIndex);
  // 按括号配对截取完整对象字面量
  let depth = 0;
  let braceEnd = -1;
  for (let i = braceStart; i < out.length; i += 1) {
    if (out[i] === '{') depth += 1;
    else if (out[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        braceEnd = i;
        break;
      }
    }
  }
  if (braceEnd < 0) {
    return null;
  }
  const objectSource = out.slice(braceStart, braceEnd + 1);
  const { namedCode, hasSpread } = buildNamedExports(objectSource);
  if (!namedCode && !hasSpread) {
    return null;
  }
  const before = out.slice(0, exportIndex).replace(/\n\s*$/, '\n');
  // 包内三个文件的导出表结尾均无分号，向后取到最近的分号或直接视为文件尾
  const semicolonIndex = out.indexOf(';', braceEnd);
  const after = semicolonIndex > braceEnd ? out.slice(semicolonIndex + 1) : '';
  const defaultExport = hasSpread ? `\nexport default (${objectSource});\n` : '\n';
  out = `${before}\n${namedCode}${defaultExport}${after}`;
  // 防御：改写后不允许再出现顶层 require 调用（闭包内死代码除外）
  if (/(^|\n)\s*(?:const|let|var)\s+[\w$]+\s*=\s*require\(/.test(out)) {
    return null;
  }
  return out;
}

/**
 * 创建适配器 CJS 模块 ESM 化插件（必须注册在适配器自身插件与裸调用补齐插件之后，
 * 保证进入本插件时语言包裁剪已完成）
 */
export function createMonacoNlsAdapterEsmPlugin(): Plugin {
  return {
    name: 'yuna:monaco-nls-adapter-esm',
    enforce: 'pre',
    transform(code, id) {
      const normalizedId = id.split('?')[0].replaceAll('\\', '/');
      if (!normalizedId.includes(ADAPTER_ROOT)) {
        return undefined;
      }
      const fileName = normalizedId.slice(normalizedId.lastIndexOf('/') + 1);
      if (!ADAPTER_CJS_FILES.includes(fileName)) {
        return undefined;
      }
      const transformed = transformAdapterCjsToEsm(code);
      if (!transformed) {
        this.warn(`monaco-nls-adapter ESM 改写未命中预期形态: ${fileName}`);
        return undefined;
      }
      return { code: transformed, map: null };
    },
  };
}
