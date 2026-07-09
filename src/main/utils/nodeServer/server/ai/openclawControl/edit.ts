import { syncProxyConfigToOpenClaw } from '../../../../../utils/openclaw/utils/openclaw-proxy';
import { LogicFuncProps } from '../../../router';
import { OpenClawControlModel } from '../../../store/ai/openclawControl';
import { OpenClawControl } from '../../../types/ai/openclawControlType';
import type { ProxySettings } from '../../../../openclaw/utils/proxy';
import { logger } from '../../../../openclaw/utils/logger';

export type OpenClawControlEditRequest = Partial<OpenClawControl>;

type OpenClawControlProps = LogicFuncProps<void, OpenClawControlEditRequest>;

// info 代理相关配置 key 集合
const PROXY_KEYS = new Set<string>([
  'proxyEnabled',
  'proxyServer',
  'proxyHttpServer',
  'proxyHttpsServer',
  'proxyAllServer',
  'proxyBypassRules',
]);

// info 判断是否包含代理相关 key
function hasProxyKey(data: Partial<OpenClawControl>): boolean {
  return Object.keys(data).some((key) => PROXY_KEYS.has(key));
}

// info OpenClaw 配置修改
export default async function (requestData: OpenClawControlProps) {
  const {
    requestBody: { body },
  } = requestData;

  await OpenClawControlModel.update(body);

  // info 代理相关配置变更时，同步代理配置并重启 Gateway
  if (hasProxyKey(body)) {
    try {
      const settings = await OpenClawControlModel.query();

      await syncProxyConfigToOpenClaw(settings as unknown as ProxySettings, {
        preserveExistingWhenDisabled: false,
      });
    } catch (err) {
      logger.warn('Failed to sync proxy config:', err);
    }

    try {
      const { getGatewayManager } = await import('../../openclaw/instance');
      const manager = getGatewayManager();
      if (manager.getStatus().state === 'running') {
        await manager.restart();
      }
    } catch (err) {
      logger.warn('Failed to restart gateway after proxy change:', err);
    }
  }

  return 'success';
}
