// info 线程级模型解析与写入：当前线程覆盖优先，空值回落全局默认
// info 线程模型读取输入
export interface ResolveThreadModelParams {
  // info 线程列表（含各自模型覆盖）
  threads: ReadonlyArray<{ id: string; modelId?: string }>;
  // info 当前线程 id
  currentId: string | null;
}

// info 读取当前线程的模型覆盖（无当前线程或无覆盖时为空）
export function resolveCurrentThreadModelId(params: ResolveThreadModelParams): string {
  const { threads, currentId } = params;
  if (!currentId) {
    return '';
  }
  const current = threads.find((thread) => thread.id === currentId);
  return current?.modelId?.trim() ?? '';
}

// info 线程模型写入依赖的最小壳契约
export interface ThreadModelShell {
  // info 平台通道调用
  invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
}

// info 线程模型写入输入
export interface WriteThreadModelParams {
  // info 平台壳（未安装时为空）
  shell: ThreadModelShell | undefined;
  // info 目标线程 id
  threadId: string | null;
  // info 模型 id（空值清除线程覆盖）
  modelId: string;
  // info 写入后刷新线程列表
  refreshThreads: () => Promise<unknown> | void;
}

// info 写入线程级模型覆盖并刷新列表；无壳或无当前线程时不写入
export async function writeCurrentThreadModelId(params: WriteThreadModelParams): Promise<boolean> {
  const { shell, threadId, modelId, refreshThreads } = params;
  if (!shell || !threadId) {
    return false;
  }
  await shell.invoke('threads:setModelId', threadId, modelId);
  await refreshThreads();
  return true;
}
