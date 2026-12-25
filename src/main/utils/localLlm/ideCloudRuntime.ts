/**
 * 本地模型窗口的 IDE 云端运行时单例：状态、选择与对话共享同一服务。
 */
import path from 'node:path';
import type { CloudState } from '../../../shared/localLlm/cloud';
import { resolveIdeCloudModelRuntimeConfig } from '../aiRuntime/ide/chat/ideChatService';
import {
  IdeCloudModelService,
  readIdeCloudModelSettings,
} from './ideCloudModelService';
import { IdeCloudModelRuntime } from './ideCloudModelRuntime';
import type { IdeCloudChatResult } from './ideCloudModelRuntime';

// 运行时公共面
export interface IdeCloudRuntime {
  getState(): Promise<CloudState>;
  setSelected(keys: readonly string[]): Promise<CloudState>;
  listModels(): Promise<{ id: string }[]>;
  chat(body: Record<string, unknown>): Promise<IdeCloudChatResult>;
  chatStream(
    body: Record<string, unknown>,
    onChunk: (chunk: Uint8Array) => void,
    signal?: AbortSignal,
  ): Promise<{ ok: true } | { ok: false; error: string }>;
}

// 按本地模型配置目录缓存运行时
const runtimeByDir = new Map<string, IdeCloudRuntime>();

// 用 IDE 精确解析链创建云端运行时
function createRuntime(dir: string): IdeCloudRuntime {
  const service = new IdeCloudModelService({
    dir,
    readSettings: readIdeCloudModelSettings,
    resolve: (ref) => {
      const result = resolveIdeCloudModelRuntimeConfig(ref.providerId, ref.entryId);
      return result.ok ? { ok: true } : { ok: false, error: result.error };
    },
  });
  const runtime = new IdeCloudModelRuntime({
    resolveConfig: (ref) => {
      const result = resolveIdeCloudModelRuntimeConfig(ref.providerId, ref.entryId);
      return result.ok ? { ok: true, config: result.config } : { ok: false, error: result.error };
    },
  });
  return {
    getState: () => service.getState(),
    setSelected: (keys) => service.setSelected(keys),
    listModels: async () => {
      const state = await service.getState();
      return state.providers
        .flatMap((provider) => provider.models)
        .filter((model) => model.selected && model.available)
        .map((model) => ({ id: model.key }));
    },
    chat: (body) => runtime.chat(body),
    chatStream: (body, onChunk, signal) => runtime.chatStream(body, onChunk, signal),
  };
}

// 取得（或创建）指定配置目录的 IDE 云端运行时
export function getIdeCloudRuntime(service: {
  getConfigFilePath?: () => string;
}): IdeCloudRuntime {
  const configFile = service.getConfigFilePath?.() ?? '';
  const dir = path.join(path.dirname(configFile), 'ide-cloud');
  let runtime = runtimeByDir.get(dir);
  if (!runtime) {
    runtime = createRuntime(dir);
    runtimeByDir.set(dir, runtime);
  }
  return runtime;
}

// 清空运行时缓存（测试用）
export function resetIdeCloudRuntime(): void {
  runtimeByDir.clear();
}
