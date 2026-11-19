/**
 * 结构模式匹配入口
 *
 * TypeScript 语法树按需加载：流规则默认关闭时不增加主进程启动负担。
 */
import type { TtsrAstMatchInput, TtsrAstMatcher } from './ttsrRuleTypes';
import { matchTtsrAstWithTypes, type TsApi } from './ttsrAstMatchCore';

/** TypeScript 模块缓存 */
let cachedTypescript: TsApi | undefined;

/**
 * 懒加载 TypeScript 模块
 * @returns TypeScript 运行时
 */
async function loadTypescript(): Promise<TsApi> {
  if (cachedTypescript) {
    return cachedTypescript;
  }
  const imported = (await import('typescript')) as unknown as TsApi & { default?: TsApi };
  cachedTypescript = imported.default ?? imported;
  return cachedTypescript;
}

/**
 * 判断源码快照是否命中任一结构模式
 * @param input 快照、模式与文件路径
 * @returns 是否命中
 */
export async function matchTtsrAst(input: TtsrAstMatchInput): Promise<boolean> {
  const api = await loadTypescript();
  return matchTtsrAstWithTypes(api, input);
}

/**
 * 创建默认结构匹配器
 * @returns 异步匹配函数
 */
export function createTtsrAstMatcher(): TtsrAstMatcher {
  return async (input) => matchTtsrAst(input);
}
