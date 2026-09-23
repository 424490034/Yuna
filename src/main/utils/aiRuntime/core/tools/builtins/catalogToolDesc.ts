/**
 * catalogToolDesc — 内置工具 description 目录取值 helper
 *
 * 内置工具注册时经目录解析 description（覆盖优先）；
 * 目录缺失、模块未就绪或测试环境无 electron 时回退代码内 fallback 常量（boot 安全）。
 */

/** 目录 description 取值（key 形如 tool.<name>；未命中或异常回退 fallback） */
export function catalogToolDesc(key: string, fallback: string): string {
  try {
    // info 惰性 require：electron 依赖（builtinPromptCatalog→app 资源定位）仅在主进程运行时可用，
    // 测试/jest 环境直接回退 fallback，保证工具工厂在任何环境可导入
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { resolvePromptText } = require('../../../ide/prompts/builtinPromptCatalog') as typeof import('../../../ide/prompts/builtinPromptCatalog');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { readPromptOverridesSafe } = require('../../../ide/prompts/promptCatalogStore') as typeof import('../../../ide/prompts/promptCatalogStore');
    const resolved = resolvePromptText(key, readPromptOverridesSafe());
    return resolved?.text ?? fallback;
  } catch {
    return fallback;
  }
}
