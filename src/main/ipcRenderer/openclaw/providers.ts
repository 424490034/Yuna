import { ipcMainHandle } from '../ipcMain';
import { IpcMainKey } from '../../consts';
import { getGatewayClient } from '../../utils/nodeServer/server/openclaw/instance';
import type { ProviderConfig } from '../../utils/openclaw/gateway/client';

export function initOpenClawProvidersIpc() {
  ipcMainHandle(IpcMainKey.OpenClawProvidersList, async () => {
    const client = getGatewayClient();
    if (!client.isConnected()) return [];
    return client.listProviders();
  });

  ipcMainHandle(IpcMainKey.OpenClawProvidersUpsert, async (_, payload: ProviderConfig) => {
    const client = getGatewayClient();
    return client.setProvider(payload);
  });

  ipcMainHandle(IpcMainKey.OpenClawProvidersDel, async (_, { providerId }: { providerId: string }) => {
    const client = getGatewayClient();
    return client.removeProvider(providerId);
  });
}
