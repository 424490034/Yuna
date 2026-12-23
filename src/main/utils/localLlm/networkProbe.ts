/**
 * 网络源体检：并行探测模型源与代码托管源的可达性与延迟，给出优先顺序建议。
 */
import { HF_MIRROR_ORIGIN, HF_ORIGIN } from './hfMirror';

// 单个网络源检测结果
export interface NetworkSourceResult {
  // 源标识
  id: string;
  // 展示名称
  label: string;
  // 检测地址
  url: string;
  // 是否可用（收到正常 HTTP 响应且非网关级错误）
  ok: boolean;
  // HTTP 状态码；请求失败为 null
  status: number | null;
  // 耗时毫秒
  latencyMs: number;
  // 失败原因简述
  error: string | null;
}

// 网络体检报告
export interface NetworkProbeReport {
  // 各源结果
  sources: NetworkSourceResult[];
  // 建议的模型下载源顺序（huggingface 或 hf-mirror）
  suggestedModelOrder: Array<'huggingface' | 'hf-mirror'>;
  // 生成时间
  checkedAt: string;
}

// 默认检测目标
const DEFAULT_TARGETS: Array<{ id: string; label: string; url: string }> = [
  { id: 'huggingface', label: 'Hugging Face 主站', url: `${HF_ORIGIN}/api/models?limit=1` },
  { id: 'hf-mirror', label: 'HF 镜像站', url: `${HF_MIRROR_ORIGIN}/api/models?limit=1` },
  { id: 'modelscope', label: 'ModelScope', url: 'https://modelscope.cn' },
  { id: 'github', label: 'GitHub', url: 'https://github.com' },
];

// 超时（默认 6000ms）
const DEFAULT_TIMEOUT_MS = 6000;

// 探测单个源
async function probeOne(
  target: { id: string; label: string; url: string },
  fetchImpl: (input: string, init?: RequestInit) => Promise<Response>,
  timeoutMs: number,
): Promise<NetworkSourceResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  try {
    const response = await fetchImpl(target.url, {
      method: 'GET',
      headers: { accept: 'application/json' },
      signal: controller.signal,
    });
    // 读取少量响应体即取消，避免下载大 JSON
    void response.body?.cancel().catch(() => undefined);
    const latencyMs = Date.now() - started;
    return {
      id: target.id,
      label: target.label,
      url: target.url,
      ok: response.status < 500 && response.status !== 404,
      status: response.status,
      latencyMs,
      error: null,
    };
  } catch (error) {
    return {
      id: target.id,
      label: target.label,
      url: target.url,
      ok: false,
      status: null,
      latencyMs: Date.now() - started,
      error: controller.signal.aborted ? 'timeout' : error instanceof Error ? error.message.slice(0, 60) : 'failed',
    };
  } finally {
    clearTimeout(timer);
  }
}

// 执行全部源体检并计算模型下载优先顺序
export async function probeNetworkSources(options?: {
  fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>;
  timeoutMs?: number;
}): Promise<NetworkProbeReport> {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const sources = await Promise.all(
    DEFAULT_TARGETS.map((target) => probeOne(target, fetchImpl, timeoutMs)),
  );
  // 模型源：镜像优先或主站优先，比较可用者延迟；都不可用时保留 hf-mirror 兜底
  const hf = sources.find((item) => item.id === 'huggingface');
  const mirror = sources.find((item) => item.id === 'hf-mirror');
  let suggestedModelOrder: Array<'huggingface' | 'hf-mirror'>;
  if (mirror?.ok && (!hf?.ok || mirror.latencyMs < hf.latencyMs * 0.8)) {
    suggestedModelOrder = ['hf-mirror', 'huggingface'];
  } else {
    suggestedModelOrder = ['huggingface', 'hf-mirror'];
  }
  return { sources, suggestedModelOrder, checkedAt: new Date().toISOString() };
}
