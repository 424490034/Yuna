import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';
import { systemKeys } from '../../../../aria2/configs/configKeys';
import type { SystemConfig } from '../../../../aria2/core/ConfigManager';

/**
 * 更改全局配置选项请求参数
 */
export interface ChangeGlobalOptionsRequest {
  options: Record<string, string>;
}

type ChangeGlobalOptionsProps = LogicFuncProps<
  ChangeGlobalOptionsRequest,
  string
>;

/** 敏感配置键 */
const SENSITIVE_KEY = /(passwd|password|secret|token|cookie|header)/i;

/**
 * 日志脱敏
 * @param options 配置对象
 * @returns 脱敏后的配置
 */
const redactOptions = (options: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(options).map(([key, value]) => [
      key,
      SENSITIVE_KEY.test(key) ? '***' : value,
    ]),
  );

/**
 * 更改全局配置选项
 * 更改Aria2引擎的全局配置选项
 */
export default async function changeGlobalOptions({
  source: _source,
  requestBody,
  responseBody: _responseBody,
}: ChangeGlobalOptionsProps): Promise<string> {
  const { options } = requestBody.body;
  // 安全相关配置只允许启动时修复，禁止运行时通过接口改写
  const blockedKeys = Object.keys(options).filter((key) =>
    [
      'rpc-secret',
      'rpc-listen-all',
      'rpc-allow-origin-all',
      'rpc-listen-port',
      'check-certificate',
    ].includes(key),
  );
  if (blockedKeys.length > 0) {
    throw new Error(`安全相关配置不允许运行时修改：${blockedKeys.join(', ')}`);
  }
  aria2Logger.info(
    '[Aria2-Server] 更改全局配置选项:',
    redactOptions(options),
  );

  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }
  if (!Aria2Application.configManager) {
    throw new Error('Aria2配置管理器未初始化');
  }

  const normalizeBoolean = (raw: string, key: string): boolean => {
    const normalized = raw.trim().toLowerCase();
    if (['true', '1', 'yes', 'on'].includes(normalized)) {
      return true;
    }
    if (['false', '0', 'no', 'off'].includes(normalized)) {
      return false;
    }
    throw new Error(`配置项 ${key} 的布尔值非法: ${raw}`);
  };

  const normalizeByCurrentType = (
    key: string,
    raw: string,
    current: unknown,
  ): unknown => {
    if (typeof current === 'boolean') {
      return normalizeBoolean(raw, key);
    }

    if (typeof current === 'number') {
      const trimmed = raw.trim();
      if (trimmed.length === 0) {
        return '';
      }
      if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
        const n = Number(trimmed);
        if (!Number.isFinite(n)) {
          throw new Error(`配置项 ${key} 的数值非法: ${raw}`);
        }
        return n;
      }
      return trimmed;
    }

    return raw;
  };

  const persistSystemUpdates: Record<string, unknown> = {};
  Object.entries(options).forEach(([key, rawValue]) => {
    if (!systemKeys.includes(key)) {
      return;
    }
    const current = Aria2Application.configManager?.getSystemConfig(key);
    persistSystemUpdates[key] = normalizeByCurrentType(
      key,
      String(rawValue),
      current,
    );
  });

  // SOCKS5 代理转换为本地 HTTP 桥接后再下发引擎
  const engineOptions = { ...options };
  if (typeof engineOptions['all-proxy'] === 'string') {
    engineOptions['all-proxy'] =
      await Aria2Application.resolveProxyUrlForEngine(
        engineOptions['all-proxy'],
      );
  }

  // 更改全局配置选项
  const result =
    await Aria2Application.engineClient.changeGlobalOption(engineOptions);

  if (Object.keys(persistSystemUpdates).length > 0) {
    Aria2Application.configManager.setSystemConfig(
      persistSystemUpdates as Partial<SystemConfig>,
    );
  }

  aria2Logger.info('[Aria2-Server] 更改全局配置选项成功');

  return result;
}
