import { classifyNatType } from '../../../main/utils/aria2/natDiagnostics/classify';
import { getNetworkSnapshot } from '../../../main/utils/aria2/natDiagnostics/networkMonitor';
import type {
  NatDiagnosticResult,
  NatHealthScore,
  NatSettings,
  PortReachability,
} from '../../../main/utils/aria2/settings/types';
import { NAT_CAPABILITIES } from './capabilities';
import type {
  NatEnginePorts,
  NatMappingStatusView,
  PortCheckFn,
  StunProbeFn,
} from './types';

/** 端口检查请求超时（毫秒） */
const PORT_CHECK_TIMEOUT_MS = 5000;
/** STUN 探测超时（毫秒） */
const STUN_TIMEOUT_MS = 4000;

/**
 * 默认端口检查
 * 端点返回 2xx 表示 externalIp:port 可达
 */
export const defaultPortCheck: PortCheckFn = async (
  endpoint,
  externalIp,
  port,
  timeoutMs,
) => {
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const target = new URL(endpoint);
    target.searchParams.set('ip', externalIp);
    target.searchParams.set('port', String(port));
    const response = await fetch(target, {
      signal: controller.signal,
      headers: { accept: 'application/json, text/plain, */*' },
    });
    return {
      reachability: response.ok ? 'reachable' : 'unreachable',
      elapsedMs: Date.now() - startedAt,
      error: response.ok ? '' : `HTTP ${response.status}`,
    };
  } catch (error) {
    return {
      reachability: 'unreachable',
      elapsedMs: Date.now() - startedAt,
      error: controller.signal.aborted
        ? '端口检查超时'
        : error instanceof Error
          ? error.message
          : String(error),
    };
  } finally {
    clearTimeout(timer);
  }
};

/** 计算 NAT 健康度 */
const computeHealth = (
  settings: NatSettings,
  btReachability: PortReachability,
  hasExternalIp: boolean,
): NatHealthScore => {
  if (!settings.enabled) {
    return 'poor';
  }
  if (btReachability === 'reachable') {
    return 'good';
  }
  if (btReachability === 'unreachable') {
    return 'poor';
  }
  return hasExternalIp ? 'fair' : 'poor';
};

/** 生成 NAT 诊断建议 */
const buildRecommendations = (
  settings: NatSettings,
  btReachability: PortReachability,
  hasExternalIp: boolean,
): string[] => {
  const items: string[] = [];
  if (!settings.enabled) {
    items.push('NAT 端口映射已关闭，可启用后重新诊断');
  }
  if (!hasExternalIp) {
    items.push('未获得 STUN 外网地址，请检查 UDP 出站或更换 STUN 服务');
  }
  if (btReachability === 'unreachable') {
    items.push('BT 监听端口不可达，请检查路由器端口映射与防火墙');
  }
  if (settings.preferredProtocol === 'pcp') {
    items.push('PCP 映射失败时，可切换回 UPnP/NAT-PMP 再试');
  }
  if (settings.stunServers.length === 0) {
    items.push('未配置 STUN 服务，NAT 类型检测不可用');
  }
  return items;
};

/** 一次诊断的输入 */
export interface RunNatDiagnosticInput {
  /** NAT 设置 */
  settings: NatSettings;
  /** 引擎端口 */
  engine: NatEnginePorts;
  /** 映射状态 */
  mapping: NatMappingStatusView;
  /** STUN 探测实现 */
  probeStun: StunProbeFn;
  /** 端口检查实现 */
  checkPort: PortCheckFn;
  /** 时钟 */
  now: () => number;
}

/**
 * 执行 NAT 探测并构造诊断结果
 * @param input 诊断输入
 * @returns 诊断结果
 */
export const runNatDiagnostic = async (
  input: RunNatDiagnosticInput,
): Promise<NatDiagnosticResult> => {
  const { settings, engine, mapping, probeStun, checkPort, now } = input;
  const startedAt = now();
  const errors: string[] = [];

  let samples: Awaited<ReturnType<StunProbeFn>>['samples'] = [];
  if (settings.natTypeDetectionEnabled) {
    try {
      const probe = await probeStun(settings.stunServers, STUN_TIMEOUT_MS);
      samples = probe.samples;
      probe.failures.forEach((failure) => {
        errors.push(`STUN ${failure.server}：${failure.error}`);
      });
    } catch (error) {
      errors.push(
        `STUN 探测失败：${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (samples.length === 0) {
      errors.push('没有可用的 STUN 响应');
    }
  }

  const network = getNetworkSnapshot();
  const externalIp = samples[0]?.ip ?? '';
  const portChecks: NatDiagnosticResult['portChecks'] = [];
  let btReachability: PortReachability = 'unknown';
  if (
    settings.portReachabilityCheckEnabled &&
    settings.portCheckerEndpoints.length > 0 &&
    externalIp
  ) {
    // 端口检查仅代表 TCP，DHT 的 UDP 可达性保持 unknown
    for (const endpoint of settings.portCheckerEndpoints) {
      try {
        const checked = await checkPort(
          endpoint,
          externalIp,
          engine.btPort,
          PORT_CHECK_TIMEOUT_MS,
        );
        portChecks.push({
          endpoint,
          reachability: checked.reachability,
          elapsedMs: checked.elapsedMs,
          error: checked.error,
        });
        if (checked.reachability === 'reachable') {
          btReachability = 'reachable';
          break;
        }
        if (checked.reachability === 'unreachable') {
          btReachability = 'unreachable';
        }
      } catch (error) {
        portChecks.push({
          endpoint,
          reachability: 'unreachable',
          elapsedMs: 0,
          error: error instanceof Error ? error.message : String(error),
        });
        btReachability = 'unreachable';
      }
    }
  }

  return {
    runAt: startedAt,
    elapsedMs: now() - startedAt,
    natType: classifyNatType(samples, network.addresses),
    externalIp,
    externalPort: samples[0]?.port ?? 0,
    gateway: settings.gateway || mapping.gateway || '',
    protocolAvailability: {
      upnp: NAT_CAPABILITIES.upnp,
      natpmp: NAT_CAPABILITIES.natpmp,
      pcp: NAT_CAPABILITIES.pcp,
    },
    portReachability: {
      btListenPort: btReachability,
      dhtListenPort: 'unknown',
    },
    portChecks,
    stunSampleCount: samples.length,
    healthScore: computeHealth(settings, btReachability, externalIp.length > 0),
    recommendations: buildRecommendations(
      settings,
      btReachability,
      externalIp.length > 0,
    ),
    errors,
  };
};
