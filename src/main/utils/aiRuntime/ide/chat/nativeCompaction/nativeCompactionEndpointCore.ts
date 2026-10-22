/**
 * 原生压缩端点形态归类
 *
 * 同一 API 协议在不同部署上的原生压缩可用性并不相同，
 * 端点形态与协议、模型共同构成能力判定的必要输入。
 */

/** Anthropic Messages 协议标识 */
export const ANTHROPIC_MESSAGES_PROTOCOL = 'anthropic-messages';

/** Bedrock Converse 协议标识 */
export const BEDROCK_CONVERSE_PROTOCOL = 'bedrock-converse';

/** 官方 Anthropic 站点标识 */
const OFFICIAL_ANTHROPIC_ORIGIN = 'https://api.anthropic.com';

/** Google Vertex 托管 Anthropic 的主机 */
const VERTEX_HOST_PATTERN = /^(?:[a-z0-9-]+[-.])?aiplatform\.googleapis\.com$/;

/** Azure AI 托管 Anthropic 的主机后缀 */
const AZURE_HOST_SUFFIX = '.services.ai.azure.com';

/** AWS 对外暴露 Anthropic 的主机 */
const AWS_EXTERNAL_ANTHROPIC_HOST_PATTERN = /^aws-external-anthropic\.[a-z0-9-]+\.api\.aws$/;

/** Bedrock 公共运行时主机 */
const BEDROCK_PUBLIC_HOST_PATTERN =
  /^(?:bedrock-runtime(?:-fips)?\.[a-z0-9-]+\.amazonaws\.com|bedrock-mantle\.(?:[a-z0-9-]+|\{region\})\.api\.aws)$/;

/** Bedrock PrivateLink 主机 */
const BEDROCK_PRIVATELINK_HOST_PATTERN =
  /^vpce-[a-z0-9-]+\.(?:bedrock-runtime(?:-fips)?|bedrock-mantle)\.[a-z0-9-]+\.vpce\.amazonaws\.com$/;

/** 聚合型厂商（模型转售层，不透出压缩 beta） */
const AGGREGATED_VENDOR_IDS: readonly string[] = ['openrouter', 'siliconflow'];

/** Bedrock 厂商标识 */
const BEDROCK_VENDOR_IDS: readonly string[] = ['bedrock', 'aws-bedrock', 'amazon-bedrock'];

/** 端点形态分类 */
export type CompactionEndpointKind =
  | 'official-anthropic'
  | 'vertex'
  | 'azure-anthropic'
  | 'aws-external-anthropic'
  | 'bedrock-anthropic'
  | 'bedrock-runtime'
  | 'unknown';

/**
 * 解析请求实际使用的 Anthropic 端点
 *
 * 端点缺省时回退官方站点；显式的环境变量重定向优先于账号自带地址。
 */
export function resolveNativeCompactionBaseUrl(params: {
  /** 账号自带端点 */
  baseUrl?: string;
  /** 厂商标识 */
  vendorId: string;
  /** 环境变量中的端点重定向 */
  envBaseUrl?: string;
}): string | undefined {
  const accountBaseUrl = params.baseUrl?.trim();
  if (accountBaseUrl) {
    return accountBaseUrl;
  }
  const vendorId = params.vendorId.trim().toLowerCase();
  if (vendorId !== 'anthropic') {
    return undefined;
  }
  const envBaseUrl = params.envBaseUrl?.trim();
  return envBaseUrl ? envBaseUrl : OFFICIAL_ANTHROPIC_ORIGIN;
}

/**
 * 判断端点是否为官方 Anthropic 站点
 *
 * 要求精确匹配站点或以站点加斜杠开头，避免形似域名被误判。
 */
function isOfficialAnthropicEndpoint(baseUrl: string): boolean {
  const lower = baseUrl.trim().toLowerCase();
  return lower === OFFICIAL_ANTHROPIC_ORIGIN || lower.startsWith(`${OFFICIAL_ANTHROPIC_ORIGIN}/`);
}

/** 判断主机是否为 Bedrock 运行时 */
function isBedrockRuntimeHost(hostname: string): boolean {
  return (
    BEDROCK_PUBLIC_HOST_PATTERN.test(hostname) || BEDROCK_PRIVATELINK_HOST_PATTERN.test(hostname)
  );
}

/** 归类端点形态 */
export function classifyCompactionEndpoint(baseUrl: string | undefined): CompactionEndpointKind {
  if (!baseUrl) {
    return 'unknown';
  }
  if (isOfficialAnthropicEndpoint(baseUrl)) {
    return 'official-anthropic';
  }
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    return 'unknown';
  }
  const hostname = url.hostname.toLowerCase();
  const pathname = url.pathname.toLowerCase();
  if (isBedrockRuntimeHost(hostname)) {
    if (pathname === '' || pathname === '/') {
      return 'bedrock-runtime';
    }
    if (pathname === '/anthropic' || pathname.startsWith('/anthropic/')) {
      return 'bedrock-anthropic';
    }
    return 'unknown';
  }
  if (VERTEX_HOST_PATTERN.test(hostname)) {
    return 'vertex';
  }
  if (hostname.endsWith(AZURE_HOST_SUFFIX)) {
    return 'azure-anthropic';
  }
  if (AWS_EXTERNAL_ANTHROPIC_HOST_PATTERN.test(hostname)) {
    return 'aws-external-anthropic';
  }
  return 'unknown';
}

/** 判断厂商是否为聚合型厂商 */
export function isAggregatedVendor(vendorId: string): boolean {
  return AGGREGATED_VENDOR_IDS.includes(vendorId);
}

/** 判断厂商是否为 Bedrock 厂商 */
export function isBedrockVendor(vendorId: string): boolean {
  return BEDROCK_VENDOR_IDS.includes(vendorId);
}
