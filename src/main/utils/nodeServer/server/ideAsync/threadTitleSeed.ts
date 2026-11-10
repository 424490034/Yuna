/**
 * 会话标题首条消息播种纯判定逻辑。
 * 从 chatRpc 抽离以便单测：不依赖快照存储、模型调用与 Electron 运行时。
 */

/** 标题播种依赖（副作用经注入隔离） */
export interface ThreadTitleSeedDeps {
  /** 默认占位标题 */
  defaultTitle: string;
  /** 用户文本截断为自动标题 */
  deriveAutoTitle: (text: string) => string;
  /** 持久化快照 */
  persist: () => void;
  /** 触发模型异步升级（userText + 模型条目 id） */
  upgrade: (userText: string, modelId?: string) => void;
}

/** 标题播种输入（目标线程最小视图 + 用户文本） */
export interface ThreadTitleSeedInput {
  /** 目标线程；不存在时为 undefined */
  target: { title: string; titleSource?: string } | undefined;
  /** 首条用户消息可见文本 */
  userText: string;
  /** 渲染层选择的模型条目 id */
  modelId?: string;
}

/**
 * 首条用户消息落库即播种标题的纯判定逻辑。
 * 命中条件：线程存在、标题仍为默认占位、非手动命名、用户文本非空。
 * 命中后写入截断标题（titleSource=auto）、持久化并触发一次模型升级。
 * @param input 目标线程与用户文本
 * @param deps 注入的副作用依赖
 * @returns 是否已播种标题
 */
export function seedThreadTitle(input: ThreadTitleSeedInput, deps: ThreadTitleSeedDeps): boolean {
  const { target, userText, modelId } = input;
  // info 非首条/已命名/线程缺失：保持既有标题
  if (!target || target.title !== deps.defaultTitle || target.titleSource === 'manual') {
    return false;
  }
  // info 空文本无法派生标题：no-op
  if (!userText.trim()) {
    return false;
  }
  target.title = deps.deriveAutoTitle(userText);
  target.titleSource = 'auto';
  deps.persist();
  deps.upgrade(userText, modelId);
  return true;
}
