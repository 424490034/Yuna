import { ipcMainHandle } from '../ipcMain';
import { IpcMainKey } from '../../consts';
import { getGatewayManager } from '../../utils/nodeServer/server/openclaw/instance';

/**
 * Provider configuration (matches Gateway RPC `providers.*` payload shape).
 * Inline definition — ClawX v0.5.3 removed the shared `ProviderConfig` from
 * gateway/client.ts; this local copy covers the IPC handler's needs.
 */
export interface ProviderConfig {
  id: string;
  name: string;
  type: 'openai' | 'anthropic' | 'ollama' | 'custom';
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  enabled: boolean;
}

export function initOpenClawProvidersIpc() {
  ipcMainHandle(IpcMainKey.OpenClawProvidersList, async () => {
    const manager = getGatewayManager();
    if (!manager.isConnected()) return [];
    return manager.rpc<ProviderConfig[]>('providers.list');
  });

  ipcMainHandle(IpcMainKey.OpenClawProvidersUpsert, async (_, payload: ProviderConfig) => {
    const manager = getGatewayManager();
    return manager.rpc<void>('providers.set', payload);
  });

  ipcMainHandle(IpcMainKey.OpenClawProvidersDel, async (_, { providerId }: { providerId: string }) => {
    const manager = getGatewayManager();
    return manager.rpc<void>('providers.remove', { providerId });
  });
}
