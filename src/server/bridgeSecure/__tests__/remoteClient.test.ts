/**
 * @jest-environment node
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { request } from '../../__tests__/helpers/serverHarness';
import { startBridgeHarness } from './helpers/bridgeHarness';

/** 请求头 */
const AUTH = { authorization: 'Bearer secret-token' };
/** 扩展标识 */
const EXTENSION_ID = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

/** 加载浏览器脚本到当前全局 */
const loadScript = (relativePath: string): void => {
  const source = readFileSync(path.resolve(relativePath), 'utf8');
  const run = new Function(
    `${source}\nif (typeof YunaSecureBridge !== 'undefined') globalThis.YunaSecureBridge = YunaSecureBridge;`,
  );
  run();
};

/** 创建扩展 API mock */
const createApi = (storage: Record<string, unknown>) => ({
  runtime: {
    id: EXTENSION_ID,
    getURL: () => `chrome-extension://${EXTENSION_ID}/`,
  },
  storage: {
    local: {
      get: async (defaults: Record<string, unknown>) => ({
        ...defaults,
        ...storage,
      }),
      set: async (patch: Record<string, unknown>) => {
        Object.assign(storage, patch);
      },
    },
  },
});

describe('浏览器扩展远程客户端', () => {
  beforeAll(() => {
    if (typeof globalThis.navigator === 'undefined') {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { userAgent: 'Chrome/120' },
      });
    }
    class ExtensionWebSocket extends WebSocket {
      constructor(url: string, protocols?: string | string[]) {
        super(url, protocols, {
          origin: `chrome-extension://${EXTENSION_ID}`,
        });
      }
    }
    Object.defineProperty(globalThis, 'WebSocket', {
      configurable: true,
      value: ExtensionWebSocket,
    });
    loadScript('resources/download-extension/vendor/secure-bridge.js');
    loadScript('resources/download-extension/src/remote-client.js');
  });

  it('完成配对、重连并提交下载', async () => {
    const harness = await startBridgeHarness();
    try {
      const created = await request(harness.port, '/api/bridge/pairing/code', {
        method: 'POST',
        headers: AUTH,
      });
      expect(created.status).toBe(201);
      const code = (created.body as { formattedCode: string }).formattedCode;
      const storage: Record<string, unknown> = {
        remoteUrl: `http://127.0.0.1:${harness.port}`,
        remotePairingCode: code,
        remoteCredential: null,
        remoteInstanceId: '',
        installationId: 'install-remote',
      };
      const factory = (
        globalThis as unknown as {
          YunaRemoteClient: {
            createRemoteClient: (options: unknown) => {
              connect: () => Promise<void>;
              disconnect: () => void;
              submit: (payload: unknown) => Promise<{ taskId: string }>;
              listTasks: (params: unknown) => Promise<{
                tasks: Array<{ id: string }>;
              }>;
              pauseTask: (taskId: string) => Promise<unknown>;
              resumeTask: (taskId: string) => Promise<unknown>;
              removeTask: (taskId: string) => Promise<unknown>;
              isConnected: () => boolean;
            };
          };
        }
      ).YunaRemoteClient;
      const errors: string[] = [];
      const client = factory.createRemoteClient({
        api: createApi(storage),
        getConfig: async () => ({ ...storage }),
        submitTimeoutMs: 5000,
        onAuthError: (reason: string) => errors.push(reason),
      });

      await client.connect();
      if (!client.isConnected()) {
        throw new Error(`remote connect failed: ${errors.join(' | ')}`);
      }
      expect(client.isConnected()).toBe(true);
      expect(storage.remoteCredential).toBeTruthy();

      const result = await client.submit({
        url: 'https://example.com/file.bin',
        filename: 'file.bin',
        headers: { Accept: 'application/octet-stream' },
        cookies: [{ name: 'sid', value: 'abc' }],
        referrer: 'https://example.com/page',
        userAgent: 'Agent/1.0',
      });
      expect(result.taskId).toBeTruthy();
      expect(harness.core.addTasks).toHaveBeenCalledWith(
        expect.objectContaining({
          headers: { Accept: 'application/octet-stream' },
          cookies: [{ name: 'sid', value: 'abc' }],
          referrer: 'https://example.com/page',
          userAgent: 'Agent/1.0',
        }),
      );

      const listed = await client.listTasks({ status: 'all' });
      expect(listed.tasks).toHaveLength(1);
      expect(listed.tasks[0].id).toBeTruthy();
      await client.pauseTask(listed.tasks[0].id);
      await client.resumeTask(listed.tasks[0].id);
      await client.removeTask(listed.tasks[0].id);
      client.disconnect();
    } finally {
      await harness.stop();
    }
  }, 30_000);
});
