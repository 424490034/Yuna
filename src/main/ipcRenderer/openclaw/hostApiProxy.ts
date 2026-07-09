import { ipcMainHandle } from '../ipcMain';
import { IpcMainKey } from '../../consts';
import { getGatewayManager } from '../../utils/nodeServer/server/openclaw/instance';
import { OpenClawControlModel } from '../../utils/nodeServer/store/ai/openclawControl';

export function initHostApiProxyIpc() {
  ipcMainHandle(IpcMainKey.HostApiFetch, async (_, { path: apiPath, method, body, headers }: {
    path: string;
    method: string;
    body?: unknown;
    headers?: Record<string, string>;
  }) => {
    const manager = getGatewayManager();
    const status = manager.getStatus();

    if (status.state !== 'running') {
      throw new Error('Gateway is not running');
    }

    const token = await OpenClawControlModel.getSetting('gatewayToken');
    const url = `http://127.0.0.1:${status.port}${apiPath}`;

    const fetchHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      ...headers,
    };
    if (token) {
      fetchHeaders.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(url, {
      method: method || 'GET',
      headers: fetchHeaders,
      body: body ? JSON.stringify(body as Record<string, unknown>) : undefined,
    });

    const result: { status: number; ok: boolean; json?: unknown; text?: string } = {
      status: response.status,
      ok: response.ok,
    };

    if (response.status !== 204) {
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        result.json = await response.json().catch(() => undefined);
      } else {
        result.text = await response.text().catch(() => '');
      }
    }

    return result;
  });

  ipcMainHandle(IpcMainKey.HostApiToken, async () => {
    const token = await OpenClawControlModel.getSetting('gatewayToken');
    return { token: token || '' };
  });
}