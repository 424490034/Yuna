// info AI 文件工具实现模式开关（灰度）：legacy=手写工具，omp=omp 上游代理工具（经 Bun worker）
// info env 优先（YUAN_AI_TOOLS_MODE=omp|legacy，开发/调试用），否则读 electron-store（默认 legacy）

import Store from 'electron-store';

/** AI 文件工具实现模式 */
export type AiToolsMode = 'legacy' | 'omp';

/** electron-store 实例 schema */
interface AiToolsConfigSchema {
  /** 文件工具实现模式 */
  aiToolsMode: AiToolsMode;
}

/** 独立配置文件（userData/ai-tools-config.json），默认 omp（五件套走 omp 上游契约；legacy 保留回退） */
const store = new Store<AiToolsConfigSchema>({
  name: 'ai-tools-config',
  defaults: { aiToolsMode: 'omp' },
});

/** 从 env 解析模式覆盖（非法值忽略） */
function resolveModeFromEnv(): AiToolsMode | undefined {
  const raw = process.env.YUAN_AI_TOOLS_MODE;
  return raw === 'legacy' || raw === 'omp' ? raw : undefined;
}

/** 读取当前文件工具实现模式（env 覆盖优先；store 未写入时兜底 omp） */
export function getAiToolsMode(): AiToolsMode {
  return resolveModeFromEnv() ?? store.get('aiToolsMode') ?? 'omp';
}

/** 设置文件工具实现模式（重启注册流程后生效） */
export function setAiToolsMode(mode: AiToolsMode): void {
  store.set('aiToolsMode', mode);
}
