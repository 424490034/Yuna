/**
 * Monaco NLS 伴生 Vite 插件（配合 monaco-editor-nls-adapter 使用）
 *
 * 背景：monaco-editor 0.52.x 的 ESM 源码同时存在两种 localize 调用风格：
 * - `import * as nls` + `nls.localize(...)`（适配器已注入模块路径）
 * - `import { localize } from '.../nls.js'` + 裸 `localize(...)`（约 68 个文件，
 *   适配器仅重写了导入来源、未注入路径，运行时将返回 undefined 导致菜单标签丢失）
 *
 * 本插件在适配器插件之后执行（同 enforce: 'pre'，按 plugins 数组顺序），补齐两件事：
 * 1. 为裸 `localize(`/`localize2(` 调用注入模块路径（与适配器的路径寻址规则一致）
 * 2. 将 `getNLSMessages/getNLSLanguage` 具名导入指回真实的 `nls.messages.js`
 *    （适配器 proxy 未导出这两个函数，重写后会导致缺导出）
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
