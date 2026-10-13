// info AI 文件工具实现模式开关（灰度）：legacy=手写工具，ide=IDE 原生代理工具（经 Bun worker）
// info env 优先（YUAN_AI_TOOLS_MODE=ide|legacy，开发/调试用），否则读 electron-store（默认 ide）

import Store from 'electron-store';

/** AI 文件工具实现模式 */
export type AiToolsMode = 'legacy' | 'ide';

/** 旧模式名兼容别名（历史配置值归一为 ide） */
const LEGACY_MODE_ALIAS = 'omp';

/** 模式取值归一：历史别名归一为当前值，未知值返回 undefined */
function normalizeMode(raw: string | undefined): AiToolsMode | undefined {
  if (raw === 'legacy' || raw === 'ide') {
    return raw;
  }
  if (raw === LEGACY_MODE_ALIAS) {
    return 'ide';
  }
  return undefined;
}

/** electron-store 实例 schema（放宽为 string 以兼容读取历史值） */
interface AiToolsConfigSchema {
  /** 文件工具实现模式 */
  aiToolsMode: string;
}

/** 独立配置文件（userData/ai-tools-config.json），默认 ide（原生套件走 IDE 契约；legacy 保留回退） */
const store = new Store<AiToolsConfigSchema>({
  name: 'ai-tools-config',
  defaults: { aiToolsMode: 'ide' },
});

/** 从 env 解析模式覆盖（非法值忽略；历史别名归一） */
function resolveModeFromEnv(): AiToolsMode | undefined {
  return normalizeMode(process.env.YUAN_AI_TOOLS_MODE);
}

/** 读取当前文件工具实现模式（env 覆盖优先；store 未写入时兜底 ide；历史别名归一并兼容） */
export function getAiToolsMode(): AiToolsMode {
  return resolveModeFromEnv() ?? normalizeMode(store.get('aiToolsMode')) ?? 'ide';
}

/** 设置文件工具实现模式（重启注册流程后生效） */
export function setAiToolsMode(mode: AiToolsMode): void {
  store.set('aiToolsMode', mode);
}
