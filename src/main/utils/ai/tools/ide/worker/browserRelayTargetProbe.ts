/**
 * relay 可用 target 探测：探活 HTTP 200 只代表 relay 服务在跑，
 * 不代表扩展已连接或存在可驱动的页面 target。
 * snapshot/screenshot/status 等依赖当前 target 的动作在「无可用 target」时
 * 会挂起或返回空，必须在路由前判定为能力不可用并降级，而不是返回不稳定结果。
 *
 * 判定口径：GET <endpoint>/json/list（CDP 标准 target 列表端点），
 * 存在至少一个 type 为 page/iframe/webview 的条目即视为可用。
 */

/** 探测超时（毫秒） */
const TARGET_PROBE_TIMEOUT_MS = 3_000;

/** 可驱动的 CDP target 类型集合（relay 合成的 tab 亦视为可用——原生 CDP 链路可 attach） */
const DRIVABLE_TARGET_TYPES = new Set(['page', 'iframe', 'webview', 'tab', 'browser']);

/** 单条 target 摘要 */
export interface RelayTargetSummary {
  type?: string;
  title?: string;
  url?: string;
}

/** 探测结果 */
export interface RelayTargetProbeResult {
  /** 是否存在可驱动 target（任一已知类型；原生 CDP 链路可 attach） */
  drivable: boolean;
  /** 是否存在上游 Playwright 引擎可采纳的 page 类型 target（上游仅认 page） */
  hasPageTarget: boolean;
  /** target 数量（请求失败为 0） */
  count: number;
  /** 失败原因（可驱动时为 undefined） */
  reason?: 'unreachable' | 'bad-payload' | 'no-target';
  /** target 摘要（截断到前 10 条） */
  targets: RelayTargetSummary[];
}

/** 读取对象数组字段 */
function toRecordArray(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && !Array.isArray(item));
}

/** GET JSON（Node http 实现：jsdom 环境无跨域 fetch，主进程 worker 场景也统一走 node:http） */
function getJson(base: string): Promise<{ status: number; payload: unknown }> {
  return new Promise((resolve, reject) => {
    // info 懒加载避免测试环境外的模块初始化开销
    void import('node:http').then(({ get }) => {
      const request = get(`${base}/json/list`, (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk: string) => {
          body += chunk;
        });
        response.on('end', () => {
          try {
            resolve({ status: response.statusCode ?? 0, payload: JSON.parse(body) as unknown });
          } catch {
            reject(new Error('invalid-json'));
          }
        });
      });
      request.on('error', reject);
      request.setTimeout(TARGET_PROBE_TIMEOUT_MS, () => {
        request.destroy(new Error('timeout'));
      });
    }, reject);
  });
}

/**
 * 探测 relay 端点的可用 target 列表。
 * @param endpointUrl relay 基地址（如 http://127.0.0.1:52815，无尾斜杠）
 */
export async function probeRelayTargets(endpointUrl: string): Promise<RelayTargetProbeResult> {
  const base = endpointUrl.replace(/\/+$/, '');
  try {
    const { status, payload } = await getJson(base);
    if (status < 200 || status >= 300) {
      return { drivable: false, hasPageTarget: false, count: 0, reason: 'unreachable', targets: [] };
    }
    const records = toRecordArray(payload);
    const targets: RelayTargetSummary[] = records.slice(0, 10).map((record) => ({
      ...(typeof record.type === 'string' ? { type: record.type } : {}),
      ...(typeof record.title === 'string' ? { title: record.title.slice(0, 120) } : {}),
      ...(typeof record.url === 'string' ? { url: record.url.slice(0, 200) } : {}),
    }));
    let hasPageTarget = false;
    const drivable = records.some((record) => {
      const type = typeof record.type === 'string' ? record.type.toLowerCase() : '';
      const known = DRIVABLE_TARGET_TYPES.has(type);
      if (type === 'page') {
        hasPageTarget = true;
      }
      return known;
    });
    return {
      drivable,
      hasPageTarget,
      count: records.length,
      targets,
      ...(drivable ? {} : { reason: 'no-target' as const }),
    };
  } catch {
    return { drivable: false, hasPageTarget: false, count: 0, reason: 'unreachable', targets: [] };
  }
}
