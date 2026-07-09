/**
 * YuanX-compatible IPC handlers
 * Registers IPC channels that match the channel names expected by the
 * renderer's api-client.ts and host-api.ts modules.
 *
 * YuanX uses channel names like "gateway:status", "settings:get", etc.
 * while the original yuan-platform uses "openclaw-gateway-status".
 * This module bridges the gap so the renderer works without modification.
 */
import { ipcMain, BrowserWindow, app } from 'electron';
import { existsSync } from 'fs';
import { readFile } from 'fs/promises';
import { join } from 'node:path';
import { getGatewayManager } from '../../utils/nodeServer/server/openclaw/instance';
import {
  getAllSettings,
  getSetting,
  setSetting,
  resetSettings,
  type AppSettings,
} from '../../utils/openclaw/utils/store';
import {
  getOpenClawStatus,
  getOpenClawDir,
  getOpenClawConfigDir,
  getOpenClawSkillsDir,
  ensureDir,
} from '../../utils/openclaw/utils/paths';
import {
  getOpenClawCliCommand,
  autoInstallCliIfNeeded,
} from '../../utils/openclaw/utils/openclaw-cli';
import { logger } from '../../utils/openclaw/utils/logger';
import { getAppUpdater } from '../../utils/openclaw/updater';
import { PORTS } from '../../utils/openclaw/utils/config';
import { GatewayRpcBackpressure } from '../../utils/openclaw/gateway/rpc-backpressure';
import { whatsAppLoginManager } from '../../utils/openclaw/utils/whatsapp-login';
import {
  checkUvInstalled,
  installUv,
  setupManagedPython,
} from '../../utils/openclaw/utils/uv-setup';
import {
  transformCronJob,
  normalizeCronDelivery,
  buildCronUpdatePatch,
} from '../../utils/nodeServer/server/openclaw/cron/utils';
import type { GatewayCronJob } from '../../utils/nodeServer/server/openclaw/cron/types';

const VISION_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/bmp',
]);

type ChatSendMediaItem = {
  filePath: string;
  mimeType: string;
  fileName: string;
};

type ChatSendWithMediaParams = {
  sessionKey: string;
  message: string;
  deliver?: boolean;
  idempotencyKey: string;
  media?: ChatSendMediaItem[];
  skills?: string[];
};

async function buildChatSendWithMediaParams(
  params: ChatSendWithMediaParams,
): Promise<Record<string, unknown>> {
  let message = params.message;
  const imageAttachments: Array<Record<string, unknown>> = [];
  const fileReferences: string[] = [];

  for (const media of params.media ?? []) {
    if (!media.filePath || !media.mimeType) continue;
    fileReferences.push(
      `[media attached: ${media.filePath} (${media.mimeType}) | ${media.filePath}]`,
    );
    if (VISION_MIME_TYPES.has(media.mimeType)) {
      const fileBuffer = await readFile(media.filePath);
      imageAttachments.push({
        content: fileBuffer.toString('base64'),
        mimeType: media.mimeType,
        fileName: media.fileName,
      });
    }
  }

  if (fileReferences.length > 0) {
    const refs = fileReferences.join('\n');
    message = message ? `${message}\n\n${refs}` : refs;
  }

  const rpcParams: Record<string, unknown> = {
    sessionKey: params.sessionKey,
    message,
    deliver: params.deliver ?? false,
    idempotencyKey: params.idempotencyKey,
  };

  if (params.skills && params.skills.length > 0) {
    rpcParams.skills = params.skills;
  }

  if (imageAttachments.length > 0) {
    rpcParams.attachments = imageAttachments;
  }

  return rpcParams;
}

// ─── Unified request protocol (app:request) ───────────────────────────────

type AppRequest = {
  id?: string;
  module: string;
  action: string;
  payload?: unknown;
};

type AppResponse = {
  id?: string;
  ok: boolean;
  data?: unknown;
  error?: { code?: string; message?: string };
};

function mapAppErrorCode(error: unknown): string {
  if (error instanceof Error) {
    const msg = error.message.toLowerCase();
    if (msg.includes('timeout') || msg.includes('timed out')) return 'TIMEOUT';
    if (
      msg.includes('network') ||
      msg.includes('econnrefused') ||
      msg.includes('enotfound')
    )
      return 'NETWORK';
    if (msg.includes('rate limit') || msg.includes('429')) return 'RATE_LIMIT';
    if (
      msg.includes('permission') ||
      msg.includes('forbidden') ||
      msg.includes('403')
    )
      return 'PERMISSION';
    if (
      msg.includes('auth') ||
      msg.includes('unauthorized') ||
      msg.includes('401')
    )
      return 'AUTH_INVALID';
    if (msg.includes('config') || msg.includes('invalid')) return 'CONFIG';
    if (msg.includes('gateway') || msg.includes('channel unavailable'))
      return 'GATEWAY';
  }
  return 'UNKNOWN';
}

const PROXY_KEYS = new Set([
  'proxyEnabled',
  'proxyServer',
  'proxyHttpServer',
  'proxyHttpsServer',
  'proxyAllServer',
  'proxyBypassRules',
]);

function isProxyKey(key: string): boolean {
  return PROXY_KEYS.has(key);
}

// ─── Provider helpers (lightweight – delegates to store & gateway RPC) ─────

async function listProvidersViaGateway(): Promise<unknown[]> {
  const manager = getGatewayManager();
  if (!manager.isConnected()) return [];
  try {
    const result = await manager.rpc('config.get', { key: 'providers' });
    return Array.isArray(result) ? result : [];
  } catch {
    return [];
  }
}

async function getProviderViaGateway(providerId: string): Promise<unknown> {
  const manager = getGatewayManager();
  if (!manager.isConnected()) return null;
  try {
    return await manager.rpc('config.get', { key: `providers.${providerId}` });
  } catch {
    return null;
  }
}

async function saveProviderViaGateway(
  config: unknown,
  _apiKey?: string,
): Promise<{ success: boolean; error?: string }> {
  const manager = getGatewayManager();
  try {
    await manager.rpc('config.patch', { providers: config });
    return { success: true };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}

async function deleteProviderViaGateway(
  providerId: string,
): Promise<{ success: boolean; error?: string }> {
  const manager = getGatewayManager();
  try {
    await manager.rpc('config.patch', { providers: { [providerId]: null } });
    return { success: true };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}

// ─── Channel config helpers ────────────────────────────────────────────────

async function getChannelConfigHelper(
  channelType: string,
): Promise<Record<string, unknown> | null> {
  try {
    const { getChannelConfig } =
      await import('../../utils/openclaw/utils/channel-config');
    const config = await getChannelConfig(channelType);
    return (config as Record<string, unknown> | undefined) ?? null;
  } catch {
    return null;
  }
}

async function saveChannelConfigHelper(
  channelType: string,
  config: Record<string, unknown>,
): Promise<void> {
  const { saveChannelConfig } =
    await import('../../utils/openclaw/utils/channel-config');
  await saveChannelConfig(channelType, config);
}

async function deleteChannelConfigHelper(channelType: string): Promise<void> {
  const { deleteChannelConfig } =
    await import('../../utils/openclaw/utils/channel-config');
  await deleteChannelConfig(channelType);
}

async function listConfiguredChannelsHelper(): Promise<string[]> {
  try {
    const { listConfiguredChannels } =
      await import('../../utils/openclaw/utils/channel-config');
    return await listConfiguredChannels();
  } catch {
    return [];
  }
}

async function getChannelFormValuesHelper(
  channelType: string,
): Promise<Record<string, unknown> | null> {
  try {
    const { getChannelFormValues } =
      await import('../../utils/openclaw/utils/channel-config');
    return (await getChannelFormValues(channelType)) as Record<
      string,
      unknown
    > | null;
  } catch {
    return null;
  }
}

async function setChannelEnabledHelper(
  channelType: string,
  enabled: boolean,
): Promise<void> {
  const { setChannelEnabled } =
    await import('../../utils/openclaw/utils/channel-config');
  await setChannelEnabled(channelType, enabled);
}

async function validateChannelConfigHelper(
  channelType: string,
): Promise<{ valid: boolean; errors?: string[]; warnings?: string[] }> {
  try {
    const { validateChannelConfig } =
      await import('../../utils/openclaw/utils/channel-config');
    return await validateChannelConfig(channelType);
  } catch (error) {
    return { valid: false, errors: [String(error)], warnings: [] };
  }
}

// ─── Registration ──────────────────────────────────────────────────────────

export function registerYuanXIpcHandlers(mainWindow: BrowserWindow): void {
  const gatewayManager = getGatewayManager();

  /** RPC 反压控制：限制 chat.history 并发，防止 Gateway 过载 */
  const rpcBackpressure = new GatewayRpcBackpressure();

  // ═══════════════════════════════════════════════════════════════════════
  //  Gateway handlers
  // ═══════════════════════════════════════════════════════════════════════

  ipcMain.handle('gateway:status', () => {
    return gatewayManager.getStatus();
  });

  ipcMain.handle('gateway:isConnected', () => {
    return gatewayManager.isConnected();
  });

  ipcMain.handle('gateway:start', async () => {
    try {
      await gatewayManager.start();
      return { success: true };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });

  ipcMain.handle('gateway:stop', async () => {
    try {
      await gatewayManager.stop();
      return { success: true };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });

  ipcMain.handle('gateway:restart', async () => {
    try {
      await gatewayManager.restart();
      return { success: true };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });

  ipcMain.handle(
    'gateway:rpc',
    async (_, method: string, params?: unknown, timeoutMs?: number) => {
      try {
        const result = await rpcBackpressure.run(
          method,
          params,
          timeoutMs,
          (rpcMethod, rpcParams, rpcTimeoutMs) =>
            gatewayManager.rpc(rpcMethod, rpcParams, rpcTimeoutMs),
        );
        return { success: true, result };
      } catch (error) {
        return { success: false, error: String(error) };
      }
    },
  );

  type GatewayHttpProxyRequest = {
    path?: string;
    method?: string;
    headers?: Record<string, string>;
    body?: unknown;
    timeoutMs?: number;
  };

  ipcMain.handle(
    'gateway:httpProxy',
    async (_, request: GatewayHttpProxyRequest) => {
      try {
        const status = gatewayManager.getStatus();
        const port = status.port || PORTS.OPENCLAW_GATEWAY;
        const requestPath =
          request?.path && request.path.startsWith('/') ? request.path : '/';
        const method = (request?.method || 'GET').toUpperCase();
        const timeoutMs =
          typeof request?.timeoutMs === 'number' && request.timeoutMs > 0
            ? request.timeoutMs
            : 15000;

        const token = await getSetting('gatewayToken');
        const headers: Record<string, string> = { ...(request?.headers ?? {}) };
        if (!headers.Authorization && !headers.authorization && token) {
          headers.Authorization = `Bearer ${token}`;
        }

        let body: string | undefined;
        if (request?.body !== undefined && request?.body !== null) {
          body =
            typeof request.body === 'string'
              ? request.body
              : JSON.stringify(request.body);
          if (!headers['Content-Type'] && !headers['content-type']) {
            headers['Content-Type'] = 'application/json';
          }
        }

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        let response: Response;
        try {
          response = await fetch(`http://127.0.0.1:${port}${requestPath}`, {
            method,
            headers,
            body,
            signal: controller.signal,
          });
        } finally {
          clearTimeout(timer);
        }

        const contentType = (
          response.headers.get('content-type') || ''
        ).toLowerCase();
        if (contentType.includes('application/json')) {
          const json = await response.json().catch(() => undefined);
          return {
            success: true,
            status: response.status,
            ok: response.ok,
            json,
          };
        }
        const text = await response.text().catch(() => '');
        return {
          success: true,
          status: response.status,
          ok: response.ok,
          text,
        };
      } catch (error) {
        return { success: false, error: String(error) };
      }
    },
  );

  ipcMain.handle('gateway:getControlUiUrl', async () => {
    try {
      const status = gatewayManager.getStatus();
      const token = await getSetting('gatewayToken');
      const port = status.port || PORTS.OPENCLAW_GATEWAY;
      const url = `http://127.0.0.1:${port}`;
      return { success: true, url, port, token };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });

  ipcMain.handle('gateway:health', async () => {
    try {
      if (!gatewayManager.isConnected()) {
        return { success: false, ok: false, error: 'Gateway not connected' };
      }
      const client =
        await import('../../utils/nodeServer/server/openclaw/instance').then(
          (m) => m.getGatewayClient(),
        );
      const health = await client.getHealth();
      return { success: true, ...health };
    } catch (error) {
      return { success: false, ok: false, error: String(error) };
    }
  });

  // ═══════════════════════════════════════════════════════════════════════
  //  Skills local handlers (不依赖 Gateway，直接读本地文件系统)
  // ═══════════════════════════════════════════════════════════════════════

  /* 列出本地所有技能（不依赖 Gateway） */
  ipcMain.handle('skill:listLocal', async () => {
    try {
      const { listLocalSkills } =
        await import('../../utils/openclaw/services/skills/local-skill-service');
      const skills = await listLocalSkills();
      return { success: true, skills };
    } catch (error) {
      return { success: false, error: String(error), skills: [] };
    }
  });

  /* 设置本地技能启用/禁用状态（直接写入 openclaw.json） */
  ipcMain.handle(
    'skill:setEnabled',
    async (_, skillKey: string, enabled: boolean) => {
      try {
        const { setSkillsEnabled } =
          await import('../../utils/openclaw/utils/skill-config');
        await setSkillsEnabled([skillKey], enabled);
        return { success: true };
      } catch (error) {
        return { success: false, error: String(error) };
      }
    },
  );

  // ═══════════════════════════════════════════════════════════════════════
  //  OpenClaw handlers
  // ═══════════════════════════════════════════════════════════════════════

  ipcMain.handle('openclaw:status', () => {
    return getOpenClawStatus();
  });

  ipcMain.handle('openclaw:isReady', () => {
    const status = getOpenClawStatus();
    return status.packageExists;
  });

  ipcMain.handle('openclaw:getDir', () => {
    return getOpenClawDir();
  });

  ipcMain.handle('openclaw:getConfigDir', () => {
    return getOpenClawConfigDir();
  });

  ipcMain.handle('openclaw:getSkillsDir', () => {
    const dir = getOpenClawSkillsDir();
    ensureDir(dir);
    return dir;
  });

  ipcMain.handle('openclaw:getCliCommand', () => {
    try {
      const status = getOpenClawStatus();
      if (!status.packageExists) {
        return {
          success: false,
          error: `OpenClaw package not found at: ${status.dir}`,
        };
      }
      if (!existsSync(status.entryPath)) {
        return {
          success: false,
          error: `OpenClaw entry script not found at: ${status.entryPath}`,
        };
      }
      return { success: true, command: getOpenClawCliCommand() };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });

  /* 手动安装 CLI 到 PATH */
  ipcMain.handle('openclaw:installCli', async () => {
    try {
      const installResult = await autoInstallCliIfNeeded();
      const command = getOpenClawCliCommand();
      return {
        success: installResult.pathUpdated || Boolean(installResult.shimPath),
        command,
        shimCreated: installResult.shimCreated,
        pathUpdated: installResult.pathUpdated,
        shimPath: installResult.shimPath,
        error: installResult.error,
      };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });

  // ═══════════════════════════════════════════════════════════════════════
  //  UV handlers (安装 uv 和 Python 环境)
  // ═══════════════════════════════════════════════════════════════════════

  /* 检查 uv 是否已安装 */
  ipcMain.handle('uv:check', async () => {
    return await checkUvInstalled();
  });

  /* 安装 uv 并设置 Python 环境 */
  ipcMain.handle('uv:install-all', async () => {
    try {
      const isInstalled = await checkUvInstalled();
      if (!isInstalled) {
        await installUv();
      }
      /* 确保 Python 3.12 环境就绪 */
      await setupManagedPython();
      return { success: true };
    } catch (error) {
      logger.error('Failed to setup uv/python:', error);
      return { success: false, error: String(error) };
    }
  });

  // ═══════════════════════════════════════════════════════════════════════
  //  Channel config handlers
  // ═══════════════════════════════════════════════════════════════════════

  const forceRestartChannels = new Set([
    'dingtalk',
    'wecom',
    'whatsapp',
    'feishu',
    'qqbot',
  ]);

  const scheduleGatewayRefresh = (
    channelType: string,
    reason: string,
  ): void => {
    if (gatewayManager.getStatus().state === 'stopped') return;
    if (forceRestartChannels.has(channelType)) {
      logger.info(`Scheduling Gateway restart after ${reason}`);
      gatewayManager.debouncedRestart();
      return;
    }
    logger.info(`Scheduling Gateway reload after ${reason}`);
    gatewayManager.debouncedReload();
  };

  ipcMain.handle(
    'channel:saveConfig',
    async (_, channelType: string, config: Record<string, unknown>) => {
      try {
        await saveChannelConfigHelper(channelType, config);
        scheduleGatewayRefresh(
          channelType,
          `channel:saveConfig (${channelType})`,
        );
        return { success: true };
      } catch (error) {
        return { success: false, error: String(error) };
      }
    },
  );

  ipcMain.handle('channel:getConfig', async (_, channelType: string) => {
    try {
      const config = await getChannelConfigHelper(channelType);
      return { success: true, config };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });

  ipcMain.handle('channel:getFormValues', async (_, channelType: string) => {
    try {
      const values = await getChannelFormValuesHelper(channelType);
      return { success: true, values };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });

  ipcMain.handle('channel:deleteConfig', async (_, channelType: string) => {
    try {
      await deleteChannelConfigHelper(channelType);
      if (gatewayManager.getStatus().state !== 'stopped') {
        gatewayManager.debouncedRestart();
      }
      return { success: true };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });

  ipcMain.handle('channel:listConfigured', async () => {
    try {
      const channels = await listConfiguredChannelsHelper();
      return { success: true, channels };
    } catch (error) {
      return { success: false, error: String(error) };
    }
  });

  ipcMain.handle(
    'channel:setEnabled',
    async (_, channelType: string, enabled: boolean) => {
      try {
        await setChannelEnabledHelper(channelType, enabled);
        if (gatewayManager.getStatus().state !== 'stopped') {
          gatewayManager.debouncedRestart();
        }
        return { success: true };
      } catch (error) {
        return { success: false, error: String(error) };
      }
    },
  );

  ipcMain.handle('channel:validate', async (_, channelType: string) => {
    try {
      const result = await validateChannelConfigHelper(channelType);
      return { success: true, ...result };
    } catch (error) {
      return {
        success: false,
        valid: false,
        errors: [String(error)],
        warnings: [],
      };
    }
  });

  ipcMain.handle(
    'channel:validateCredentials',
    async (_, channelType: string, _config: Record<string, string>) => {
      try {
        const result = await validateChannelConfigHelper(channelType);
        return { success: true, ...result };
      } catch (error) {
        return {
          success: false,
          valid: false,
          errors: [String(error)],
          warnings: [],
        };
      }
    },
  );

  // ═══════════════════════════════════════════════════════════════════════
  //  Host API proxy handlers
  // ═══════════════════════════════════════════════════════════════════════

  ipcMain.handle('hostapi:token', async () => {
    try {
      const token = await getSetting('gatewayToken');
      return token || '';
    } catch {
      return '';
    }
  });

  ipcMain.handle(
    'hostapi:fetch',
    async (
      _,
      request: {
        path: string;
        method?: string;
        headers?: Record<string, string>;
        body?: unknown;
      },
    ) => {
      try {
        const requestPath =
          typeof request?.path === 'string' ? request.path : '';
        if (!requestPath || !requestPath.startsWith('/')) {
          throw new Error(`Invalid host API path: ${String(request?.path)}`);
        }

        const status = gatewayManager.getStatus();
        if (status.state !== 'running') {
          throw new Error('Gateway is not running');
        }

        const method = (request.method || 'GET').toUpperCase();
        const headers: Record<string, string> = { ...(request.headers || {}) };
        const token = await getSetting('gatewayToken');
        if (token) {
          headers['Authorization'] = `Bearer ${token}`;
        }

        let body: string | undefined;
        if (request.body !== undefined && request.body !== null) {
          body =
            typeof request.body === 'string'
              ? request.body
              : JSON.stringify(request.body);
          if (!headers['Content-Type'] && !headers['content-type']) {
            headers['Content-Type'] = 'application/json';
          }
        }

        const url = `http://127.0.0.1:${status.port}${requestPath}`;
        const response = await fetch(url, { method, headers, body });

        const data: {
          status: number;
          ok: boolean;
          json?: unknown;
          text?: string;
        } = {
          status: response.status,
          ok: response.ok,
        };

        if (response.status !== 204) {
          const contentType = response.headers.get('content-type') || '';
          if (contentType.includes('application/json')) {
            data.json = await response.json().catch(() => undefined);
          } else {
            data.text = await response.text().catch(() => '');
          }
        }

        return { ok: true, data };
      } catch (error) {
        return {
          ok: false,
          error: {
            message: error instanceof Error ? error.message : String(error),
          },
        };
      }
    },
  );

  // ═══════════════════════════════════════════════════════════════════════
  //  Unified request protocol (app:request)
  // ═══════════════════════════════════════════════════════════════════════

  const handleProxySettingsChange = async () => {
    const settings = await getAllSettings();
    try {
      const { syncProxyConfigToOpenClaw } =
        await import('../../utils/openclaw/utils/openclaw-proxy');
      await syncProxyConfigToOpenClaw(settings, {
        preserveExistingWhenDisabled: false,
      });
    } catch (err) {
      logger.warn('Failed to sync proxy config:', err);
    }
    if (gatewayManager.getStatus().state === 'running') {
      await gatewayManager.restart();
    }
  };

  ipcMain.handle(
    'app:request',
    async (_, request: AppRequest): Promise<AppResponse> => {
      if (
        !request ||
        typeof request.module !== 'string' ||
        typeof request.action !== 'string'
      ) {
        return {
          id: request?.id,
          ok: false,
          error: { code: 'VALIDATION', message: 'Invalid app request format' },
        };
      }

      try {
        let data: unknown;

        switch (request.module) {
          // ─── App ───────────────────────────────────────────
          case 'app': {
            if (request.action === 'version') data = app.getVersion();
            else if (request.action === 'name') data = app.getName();
            else if (request.action === 'platform') data = process.platform;
            else {
              return {
                id: request.id,
                ok: false,
                error: {
                  code: 'UNSUPPORTED',
                  message: `APP_REQUEST_UNSUPPORTED:${request.module}.${request.action}`,
                },
              };
            }
            break;
          }

          // ─── Settings ──────────────────────────────────────
          case 'settings': {
            if (request.action === 'getAll') {
              data = await getAllSettings();
              break;
            }
            if (request.action === 'get') {
              const payload = request.payload as
                | { key?: keyof AppSettings }
                | [keyof AppSettings]
                | undefined;
              const key = Array.isArray(payload) ? payload[0] : payload?.key;
              if (!key) throw new Error('Invalid settings.get payload');
              data = await getSetting(key);
              break;
            }
            if (request.action === 'set') {
              const payload = request.payload as
                | {
                    key?: keyof AppSettings;
                    value?: AppSettings[keyof AppSettings];
                  }
                | [keyof AppSettings, AppSettings[keyof AppSettings]]
                | undefined;
              const key = Array.isArray(payload) ? payload[0] : payload?.key;
              const value = Array.isArray(payload)
                ? payload[1]
                : payload?.value;
              if (!key) throw new Error('Invalid settings.set payload');
              await setSetting(key, value as never);
              if (isProxyKey(key)) {
                await handleProxySettingsChange();
              }
              data = { success: true };
              break;
            }
            if (request.action === 'setMany') {
              const patch = (request.payload ?? {}) as Partial<AppSettings>;
              const entries = Object.entries(patch) as Array<
                [keyof AppSettings, AppSettings[keyof AppSettings]]
              >;
              for (const [key, value] of entries) {
                await setSetting(key, value as never);
              }
              if (entries.some(([key]) => isProxyKey(key))) {
                await handleProxySettingsChange();
              }
              data = { success: true };
              break;
            }
            if (request.action === 'reset') {
              await resetSettings();
              const settings = await getAllSettings();
              await handleProxySettingsChange();
              data = { success: true, settings };
              break;
            }
            return {
              id: request.id,
              ok: false,
              error: {
                code: 'UNSUPPORTED',
                message: `APP_REQUEST_UNSUPPORTED:${request.module}.${request.action}`,
              },
            };
          }

          // ─── Provider ──────────────────────────────────────
          case 'provider': {
            if (request.action === 'list') {
              data = await listProvidersViaGateway();
              break;
            }
            if (request.action === 'get') {
              const payload = request.payload as
                | { providerId?: string }
                | string
                | undefined;
              const providerId =
                typeof payload === 'string' ? payload : payload?.providerId;
              if (!providerId) throw new Error('Invalid provider.get payload');
              data = await getProviderViaGateway(providerId);
              break;
            }
            if (request.action === 'save') {
              const payload = request.payload as
                | { config?: unknown; apiKey?: string }
                | [unknown, string?]
                | undefined;
              const config = Array.isArray(payload)
                ? payload[0]
                : payload?.config;
              const apiKey = Array.isArray(payload)
                ? payload[1]
                : payload?.apiKey;
              if (!config) throw new Error('Invalid provider.save payload');
              data = await saveProviderViaGateway(config, apiKey);
              break;
            }
            if (request.action === 'delete') {
              const payload = request.payload as
                | { providerId?: string }
                | string
                | undefined;
              const providerId =
                typeof payload === 'string' ? payload : payload?.providerId;
              if (!providerId)
                throw new Error('Invalid provider.delete payload');
              data = await deleteProviderViaGateway(providerId);
              break;
            }
            if (request.action === 'hasApiKey') {
              data = false;
              break;
            }
            if (request.action === 'getApiKey') {
              data = null;
              break;
            }
            if (request.action === 'validateKey') {
              data = { valid: false, error: 'Not implemented in this build' };
              break;
            }
            if (request.action === 'setDefault') {
              data = { success: true };
              break;
            }
            if (request.action === 'getDefault') {
              data = null;
              break;
            }
            if (
              request.action === 'setApiKey' ||
              request.action === 'updateWithKey' ||
              request.action === 'deleteApiKey'
            ) {
              data = { success: true };
              break;
            }
            return {
              id: request.id,
              ok: false,
              error: {
                code: 'UNSUPPORTED',
                message: `APP_REQUEST_UNSUPPORTED:${request.module}.${request.action}`,
              },
            };
          }

          // ─── Cron ──────────────────────────────────────────
          case 'cron': {
            if (request.action === 'list') {
              const jobs: GatewayCronJob[] = [];
              let usedFallback = false;

              try {
                // 使用 8s 超时，避免 Gateway 繁忙时长时间阻塞
                const result = await gatewayManager.rpc('cron.list', {
                  includeDisabled: true,
                }, 8000);
                const fetchedJobs =
                  (result as { jobs?: GatewayCronJob[] })?.jobs ?? [];
                jobs.push(...fetchedJobs);
              } catch {
                // 回退：Gateway RPC 失败或超时时，直接从磁盘读取 cron.json
                try {
                  const cronJsonPath = join(getOpenClawConfigDir(), 'cron', 'cron.json');
                  const raw = await readFile(cronJsonPath, 'utf-8');
                  const parsed = JSON.parse(raw);
                  const fileJobs = Array.isArray(parsed) ? parsed : (parsed?.jobs ?? []);
                  jobs.push(...(fileJobs as GatewayCronJob[]));
                  usedFallback = true;
                } catch {
                  // 回退数据也不可用
                }
              }

              // 非回退模式下，执行自动修复
              if (!usedFallback && jobs.length > 0) {
                // 修复 delivery.channel 缺失
                const jobsToRepairDelivery = jobs.filter((job) => {
                  const isIsolatedAgent =
                    (job.sessionTarget === 'isolated' || !job.sessionTarget) &&
                    job.payload?.kind === 'agentTurn';
                  return (
                    isIsolatedAgent &&
                    job.delivery?.mode === 'announce' &&
                    !job.delivery?.channel
                  );
                });

                if (jobsToRepairDelivery.length > 0) {
                  void (async () => {
                    for (const job of jobsToRepairDelivery) {
                      try {
                        await gatewayManager.rpc('cron.update', {
                          id: job.id,
                          patch: { delivery: { mode: 'none' } },
                        });
                      } catch { /* 忽略单任务修复失败 */ }
                    }
                  })();
                  for (const job of jobsToRepairDelivery) {
                    job.delivery = { mode: 'none' };
                    if (job.state?.lastError?.includes('Channel is required')) {
                      job.state.lastError = undefined;
                      job.state.lastStatus = 'ok';
                    }
                  }
                }

                // 修复 agentId 缺失
                const jobsToRepairAgent = jobs.filter((job) => {
                  const jobAgentId = (job as unknown as { agentId?: string }).agentId;
                  return (
                    (job.sessionTarget === 'isolated' || !job.sessionTarget) &&
                    job.payload?.kind === 'agentTurn' &&
                    jobAgentId === undefined
                  );
                });

                if (jobsToRepairAgent.length > 0) {
                  void (async () => {
                    for (const job of jobsToRepairAgent) {
                      try {
                        await gatewayManager.rpc('cron.update', {
                          id: job.id,
                          patch: { agentId: 'main' },
                        });
                      } catch { /* 忽略单任务修复失败 */ }
                    }
                  })();
                  for (const job of jobsToRepairAgent) {
                    (job as unknown as { agentId: string }).agentId = 'main';
                  }
                }
              }

              /* 将 Gateway 格式转换为前端友好格式 */
              data = jobs.map((job) => ({
                ...transformCronJob(job),
                ...(usedFallback ? { _fromFallback: true } : {}),
              }));
              break;
            }
            if (request.action === 'create') {
              /* 前端传入的创建参数格式 */
              type CronCreateInput = {
                name: string;
                message: string;
                schedule: string;
                delivery?: {
                  mode: string;
                  channel?: string;
                  to?: string;
                  accountId?: string;
                };
                enabled?: boolean;
                agentId?: string;
              };
              const payload = request.payload as
                | { input?: CronCreateInput }
                | [CronCreateInput]
                | CronCreateInput
                | undefined;
              let input: CronCreateInput | undefined;
              if (Array.isArray(payload)) {
                input = payload[0];
              } else if (
                payload &&
                typeof payload === 'object' &&
                'input' in payload
              ) {
                input = payload.input;
              } else {
                input = payload as CronCreateInput | undefined;
              }
              if (!input) throw new Error('Invalid cron.create payload');
              /* 将前端格式转换为 Gateway 要求的完整格式 */
              const agentId =
                typeof input.agentId === 'string' && input.agentId.trim()
                  ? input.agentId.trim()
                  : 'main';
              const gatewayInput = {
                name: input.name,
                schedule: { kind: 'cron' as const, expr: input.schedule },
                payload: { kind: 'agentTurn' as const, message: input.message },
                enabled: input.enabled ?? true,
                wakeMode: 'next-heartbeat' as const,
                sessionTarget: 'isolated' as const,
                agentId,
                delivery: normalizeCronDelivery(input.delivery),
              };
              const created = await gatewayManager.rpc(
                'cron.add',
                gatewayInput,
              );
              /* 将 Gateway 返回格式转换为前端友好格式 */
              data =
                created && typeof created === 'object'
                  ? transformCronJob(created as GatewayCronJob)
                  : created;
              break;
            }
            if (request.action === 'update') {
              const payload = request.payload as
                | { id?: string; input?: Record<string, unknown> }
                | [string, Record<string, unknown>]
                | undefined;
              const id = Array.isArray(payload) ? payload[0] : payload?.id;
              const input = Array.isArray(payload)
                ? payload[1]
                : payload?.input;
              if (!id || !input) throw new Error('Invalid cron.update payload');
              /* 使用 buildCronUpdatePatch 转换更新数据格式 */
              const patch = buildCronUpdatePatch(input);
              data = await gatewayManager.rpc('cron.update', {
                id,
                patch,
              });
              break;
            }
            if (request.action === 'delete') {
              const payload = request.payload as
                | { id?: string }
                | string
                | undefined;
              const id = typeof payload === 'string' ? payload : payload?.id;
              if (!id) throw new Error('Invalid cron.delete payload');
              data = await gatewayManager.rpc('cron.remove', { id });
              break;
            }
            if (request.action === 'toggle') {
              const payload = request.payload as
                | { id?: string; enabled?: boolean }
                | [string, boolean]
                | undefined;
              const id = Array.isArray(payload) ? payload[0] : payload?.id;
              const enabled = Array.isArray(payload)
                ? payload[1]
                : payload?.enabled;
              if (!id || typeof enabled !== 'boolean')
                throw new Error('Invalid cron.toggle payload');
              data = await gatewayManager.rpc('cron.update', {
                id,
                patch: { enabled },
              });
              break;
            }
            if (request.action === 'trigger') {
              const payload = request.payload as
                | { id?: string }
                | string
                | undefined;
              const id = typeof payload === 'string' ? payload : payload?.id;
              if (!id) throw new Error('Invalid cron.trigger payload');
              data = await gatewayManager.rpc('cron.run', {
                id,
                mode: 'force',
              });
              break;
            }
            return {
              id: request.id,
              ok: false,
              error: {
                code: 'UNSUPPORTED',
                message: `APP_REQUEST_UNSUPPORTED:${request.module}.${request.action}`,
              },
            };
          }

          // ─── Usage ─────────────────────────────────────────
          case 'usage': {
            if (request.action === 'recentTokenHistory') {
              try {
                const { getRecentTokenUsageHistory } =
                  await import('../../utils/openclaw/utils/token-usage');
                const limitPayload = request.payload as
                  | { limit?: number }
                  | undefined;
                const limit =
                  typeof limitPayload?.limit === 'number'
                    ? limitPayload.limit
                    : 500;
                data = await getRecentTokenUsageHistory(limit);
              } catch {
                data = [];
              }
              break;
            }
            return {
              id: request.id,
              ok: false,
              error: {
                code: 'UNSUPPORTED',
                message: `APP_REQUEST_UNSUPPORTED:${request.module}.${request.action}`,
              },
            };
          }

          // ─── Update ────────────────────────────────────────
          case 'update': {
            const updater = getAppUpdater();
            if (!updater) {
              data = { success: false, error: 'Updater not initialized' };
              break;
            }
            if (request.action === 'status') {
              data = updater.getStatus();
              break;
            }
            if (request.action === 'version') {
              data = updater.getCurrentVersion();
              break;
            }
            if (request.action === 'check') {
              try {
                await updater.checkForUpdates();
                data = { success: true, status: updater.getStatus() };
              } catch (error) {
                data = {
                  success: false,
                  error: String(error),
                  status: updater.getStatus(),
                };
              }
              break;
            }
            if (request.action === 'download') {
              try {
                await updater.downloadUpdate();
                data = { success: true };
              } catch (error) {
                data = { success: false, error: String(error) };
              }
              break;
            }
            if (request.action === 'install') {
              updater.quitAndInstall();
              data = { success: true };
              break;
            }
            if (request.action === 'cancelAutoInstall') {
              updater.cancelAutoInstall();
              data = { success: true };
              break;
            }
            if (request.action === 'setChannel') {
              const channel = request.payload as 'stable' | 'beta' | 'dev';
              updater.setChannel(channel);
              data = { success: true };
              break;
            }
            if (request.action === 'setAutoDownload') {
              const enable = request.payload as boolean;
              updater.setAutoDownload(enable);
              data = { success: true };
              break;
            }
            data = { success: false, error: 'Not implemented' };
            break;
          }

          default:
            return {
              id: request.id,
              ok: false,
              error: {
                code: 'UNSUPPORTED',
                message: `APP_REQUEST_UNSUPPORTED:${request.module}.${request.action}`,
              },
            };
        }

        return { id: request.id, ok: true, data };
      } catch (error) {
        return {
          id: request.id,
          ok: false,
          error: {
            code: mapAppErrorCode(error),
            message: error instanceof Error ? error.message : String(error),
          },
        };
      }
    },
  );

  // ═══════════════════════════════════════════════════════════════════════
  //  Chat send with media
  // ═══════════════════════════════════════════════════════════════════════

  ipcMain.handle(
    'chat:sendWithMedia',
    async (_, params: ChatSendWithMediaParams) => {
      try {
        const result = await gatewayManager.rpc(
          'chat.send',
          await buildChatSendWithMediaParams(params),
          120000,
        );
        return { success: true, result };
      } catch (error) {
        return { success: false, error: String(error) };
      }
    },
  );

  // ═══════════════════════════════════════════════════════════════════════
  //  Media thumbnails (supports local filePath and Gateway outgoing media)
  // ═══════════════════════════════════════════════════════════════════════

  ipcMain.handle(
    'media:getThumbnails',
    async (
      _,
      paths: Array<{
        filePath?: string;
        gatewayUrl?: string;
        mimeType: string;
      }>,
    ) => {
      const { stat } = await import('node:fs/promises');
      const { homedir } = await import('node:os');
      const { join } = await import('node:path');
      const { readFile: readFileP } = await import('node:fs/promises');
      const results: Record<
        string,
        { preview: string | null; fileSize: number }
      > = {};

      for (const entry of paths) {
        const key = entry.filePath || entry.gatewayUrl;
        if (!key) continue;

        try {
          let resolvedPath = entry.filePath;
          let resolvedMime = entry.mimeType;

          if (!resolvedPath && entry.gatewayUrl) {
            const match = entry.gatewayUrl.match(
              /\/api\/chat\/media\/outgoing\/[^/]+\/([^/]+)\//,
            );
            if (!match?.[1]) {
              results[key] = { preview: null, fileSize: 0 };
              continue;
            }
            const attachmentId = decodeURIComponent(match[1]);
            if (!/^[A-Za-z0-9._-]+$/.test(attachmentId)) {
              results[key] = { preview: null, fileSize: 0 };
              continue;
            }
            const recordPath = join(
              homedir(),
              '.openclaw',
              'media',
              'outgoing',
              'records',
              `${attachmentId}.json`,
            );
            const raw = await readFileP(recordPath, 'utf-8');
            const record = JSON.parse(raw) as {
              original?: { path?: string; contentType?: string };
            };
            if (!record.original?.path) {
              results[key] = { preview: null, fileSize: 0 };
              continue;
            }
            resolvedPath = record.original.path;
            resolvedMime = record.original.contentType || entry.mimeType;
          }

          if (!resolvedPath) {
            results[key] = { preview: null, fileSize: 0 };
            continue;
          }

          const s = await stat(resolvedPath);
          let preview: string | null = null;
          if (resolvedMime?.startsWith('image/')) {
            const nativeImage = (await import('electron')).nativeImage;
            const buf = await readFileP(resolvedPath);
            const img = nativeImage.createFromBuffer(buf);
            if (!img.isEmpty()) {
              const maxDim = 512;
              const size = img.getSize();
              if (size.width > maxDim || size.height > maxDim) {
                const scale = maxDim / Math.max(size.width, size.height);
                const resized = img.resize({
                  width: Math.round(size.width * scale),
                  height: Math.round(size.height * scale),
                });
                preview = resized.toDataURL();
              } else {
                preview = img.toDataURL();
              }
            }
          }
          results[key] = { preview, fileSize: s.size };
        } catch {
          results[key] = { preview: null, fileSize: 0 };
        }
      }
      return results;
    },
  );

  // ═══════════════════════════════════════════════════════════════════════
  //  Gateway event forwarding to renderer
  // ═══════════════════════════════════════════════════════════════════════

  gatewayManager.on('status', (status: unknown) => {
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send('gateway:status-changed', status);
    }
  });

  gatewayManager.on('message', (message: unknown) => {
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send('gateway:message', message);
    }
  });

  gatewayManager.on('notification', (notification: unknown) => {
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send('gateway:notification', notification);
    }
  });

  gatewayManager.on('channel:status', (data: unknown) => {
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send('gateway:channel-status', data);
    }
  });

  gatewayManager.on('chat:message', (data: unknown) => {
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send('gateway:chat-message', data);
    }
  });

  gatewayManager.on('chat:runtime-event', (data: unknown) => {
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send('chat:runtime-event', data);
    }
  });

  gatewayManager.on('exit', (code: unknown) => {
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send('gateway:exit', code);
    }
  });

  gatewayManager.on('error', (error: Error) => {
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send('gateway:error', error.message);
    }
  });

  // ═══════════════════════════════════════════════════════════════════════
  //  WhatsApp login event forwarding to renderer（与 YuanX 一致）
  // ═══════════════════════════════════════════════════════════════════════

  whatsAppLoginManager.on('qr', (data: unknown) => {
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send('channel:whatsapp-qr', data);
    }
  });

  whatsAppLoginManager.on('success', (data: unknown) => {
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send('channel:whatsapp-success', data);
    }
  });

  whatsAppLoginManager.on('error', (error: unknown) => {
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send('channel:whatsapp-error', error);
    }
  });

  logger.info('[yuanx-compat] YuanX-compatible IPC handlers registered');
}
