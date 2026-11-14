import { connect } from 'node:net';
import { isProxyHost, normalizeProxySettings } from './settings';
import type { ProxySettings, ProxyValidationResult } from './types';

/** 校验超时（毫秒） */
const VALIDATE_TIMEOUT_MS = 3000;

/**
 * 校验代理配置结构
 * @param settings 代理设置
 * @returns 校验结果
 */
export const validateProxySettings = (
  settings: ProxySettings,
): ProxyValidationResult => {
  const normalized = normalizeProxySettings(settings);
  if (!normalized.enabled) {
    return { ok: true, reason: '代理未启用' };
  }
  if (!normalized.host) {
    return { ok: false, reason: '代理主机格式无效' };
  }
  if (!isProxyHost(normalized.host)) {
    return { ok: false, reason: '代理主机格式无效' };
  }
  if (normalized.port < 1 || normalized.port > 65535) {
    return { ok: false, reason: '代理端口必须在 1-65535 之间' };
  }
  const scopes = normalized.scopes;
  if (
    !scopes.download &&
    !scopes.updateApp &&
    !scopes.updateTrackers &&
    !scopes.plugins
  ) {
    return { ok: false, reason: '至少需要启用一个代理作用域' };
  }
  return { ok: true, reason: '' };
};

/**
 * 校验代理端口连通性
 * @param settings 代理设置
 * @param timeoutMs 超时时间
 * @returns 校验结果
 */
export const validateProxyEndpoint = (
  settings: ProxySettings,
  timeoutMs = VALIDATE_TIMEOUT_MS,
): Promise<ProxyValidationResult> => {
  const structure = validateProxySettings(settings);
  if (!structure.ok) {
    return Promise.resolve(structure);
  }
  const normalized = normalizeProxySettings(settings);
  if (!normalized.enabled) {
    return Promise.resolve({ ok: true, reason: '代理未启用' });
  }
  return new Promise((resolve) => {
    const socket = connect({
      host: normalized.host,
      port: normalized.port,
    });
    let settled = false;
    const finish = (result: ProxyValidationResult) => {
      if (settled) {
        return;
      }
      settled = true;
      socket.destroy();
      resolve(result);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish({ ok: true, reason: '' }));
    socket.once('timeout', () =>
      finish({ ok: false, reason: '代理端口连接超时' }),
    );
    socket.once('error', (error) =>
      finish({
        ok: false,
        reason: `代理端口不可达：${error.message}`,
      }),
    );
  });
};
