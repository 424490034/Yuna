/**
 * blobBroker/types — 图像外链托管的共享类型（纯类型层，无运行时依赖）。
 *
 * 职责：定义设置形状、上传器标识、缓存条目、统计快照与运行时依赖接口；
 * 供 core 决策层、上传器与服务层共同消费，避免循环依赖。
 */

/** 上传器标识（按优先级排列的链路成员） */
export type BlobBrokerUploaderId = 'provider-files' | 'self-hosted' | 'anonymous';

/** 模型 provider 原生文件上传提供方 */
export type BlobBrokerProviderFileProvider = 'openai' | 'anthropic';

/** 外链引用来源（写入统计与缓存） */
export type BlobBrokerReferenceSource = 'provider-file' | 'self-hosted' | 'anonymous';

/** 自托管 HTTP 上传器设置 */
export interface BlobBrokerSelfHostedSettings {
	/** 上传端点（http/https 绝对地址；空字符串表示未配置） */
	endpoint: string;
	/** 认证令牌（仅以 Authorization: Bearer 发送，不落日志） */
	token: string;
	/** multipart 文件字段名 */
	fieldName: string;
}

/** provider 原生 files 上传开关 */
export interface BlobBrokerProviderFilesSettings {
	/** OpenAI Files API 上传开关 */
	openai: boolean;
	/** Anthropic Files API 上传开关 */
	anthropic: boolean;
}

/** 图像外链托管设置（agent.blobBroker 设置域） */
export interface BlobBrokerSettings {
	/** 总开关（缺省关闭：关闭时发送链路零改写） */
	enabled: boolean;
	/** 上传器优先级（按顺序尝试；空数组回落缺省顺序） */
	priority: BlobBrokerUploaderId[];
	/** provider 原生 files 上传开关 */
	providerFiles: BlobBrokerProviderFilesSettings;
	/** 自托管 HTTP 上传器设置 */
	selfHosted: BlobBrokerSelfHostedSettings;
	/** 缓存容量上限（按原始 base64 字节累计；0 表示不限制） */
	cacheCapacityBytes: number;
	/** 缓存条目保留窗口（小时；0 表示不过期） */
	ttlHours: number;
}

/** 模型请求侧 provider 上下文（来自本轮模型解析结果） */
export interface BlobBrokerProviderContext {
	/** 协议（openai-responses/openai-completions/anthropic-messages/google-gemini） */
	apiProtocol: string;
	/** 厂商标识 */
	vendorId: string;
	/** 端点基址 */
	baseUrl: string;
	/** API Key（OAuth 场景可能为空） */
	apiKey: string;
	/** OAuth 访问令牌（Anthropic OAuth 场景使用） */
	oauthAccessToken?: string;
}

/** 单条外链引用（缓存与改写共用） */
export interface BlobBrokerReference {
	/** 引用来源 */
	source: BlobBrokerReferenceSource;
	/** 公网 URL（URL 上传器产出） */
	url?: string;
	/** provider 原生文件提供方 */
	provider?: BlobBrokerProviderFileProvider;
	/** provider 原生文件 id */
	fileId?: string;
	/** provider 原生文件占位 URL（请求体改写前写入消息） */
	markerUrl?: string;
}

/** 缓存条目（磁盘持久化的最小单元） */
export interface BlobBrokerCacheEntry {
	/** 内容哈希（sha256 小写十六进制） */
	hash: string;
	/** 图片 MIME */
	mimeType: string;
	/** 外链引用 */
	reference: BlobBrokerReference;
	/** 原始 base64 文本字节数 */
	inlineBytes: number;
	/** 引用文本字节数（URL 或占位 URL 长度） */
	referenceBytes: number;
	/** 远端对象字节数（上传的原始字节） */
	remoteBytes: number;
	/** provider 文件作用域（仅 provider-file 引用使用） */
	providerScope?: string;
	/** 远端租约到期时刻（毫秒；provider 文件自有有效期，到期即不可复用） */
	expiresAt?: number;
	/** 首次写入时刻 */
	createdAt: number;
	/** 最近命中时刻 */
	lastUsedAt: number;
}

/** 单一来源的统计计数 */
export interface BlobBrokerSourceStats {
	/** 上传次数 */
	uploads: number;
	/** 命中次数 */
	hits: number;
	/** 原始 base64 文本字节数 */
	inlineBytes: number;
	/** 引用文本字节数 */
	referenceBytes: number;
	/** 节省文本字节数 */
	savedBytes: number;
}

/** 汇总统计快照（设置页 RPC 展示） */
export interface BlobBrokerStatsSnapshot {
	/** 当前缓存条目数 */
	entries: number;
	/** 缓存命中次数 */
	hits: number;
	/** 上传次数 */
	uploads: number;
	/** 失败次数 */
	failures: number;
	/** 原始 base64 文本字节数（命中 + 上传） */
	inlineBytes: number;
	/** 引用文本字节数（命中 + 上传） */
	referenceBytes: number;
	/** 远端对象字节数（仅上传） */
	remoteBytes: number;
	/** 节省文本字节数 */
	savedBytes: number;
	/** 失败原因计数 */
	failuresByReason: Record<string, number>;
	/** 按来源统计 */
	bySource: Record<string, BlobBrokerSourceStats>;
	/** 快照时刻 */
	updatedAt: number;
}

/** provider 原生文件上传入参 */
export interface ProviderFileUploadInput {
	/** 本轮模型上下文 */
	provider: BlobBrokerProviderContext;
	/** 原始图片字节 */
	bytes: Buffer;
	/** 图片 MIME */
	mimeType: string;
	/** 上传文件名 */
	filename: string;
	/** 会话/请求级取消信号 */
	signal?: AbortSignal;
}

/** provider 远端删除动作（仅进程内保留，禁止写入索引/日志） */
export interface ProviderFileDeleteAction {
	/** 删除地址 */
	url: string;
	/** HTTP 方法 */
	method: 'DELETE';
	/** 认证头（含凭据，仅内存使用） */
	headers: Record<string, string>;
}

/** provider 原生文件上传结果 */
export interface ProviderFileUploadResult {
	/** 提供方 */
	provider: BlobBrokerProviderFileProvider;
	/** 远端文件 id */
	fileId: string;
	/** 远端字节数 */
	bytes: number;
	/** 远端过期时刻（毫秒，可选） */
	expiresAt?: number;
	/** 远端删除动作（可选；用于缓存清理） */
	delete?: ProviderFileDeleteAction;
}

/** URL 上传入参 */
export interface UrlUploadInput {
	/** 原始图片字节 */
	bytes: Buffer;
	/** 图片 MIME */
	mimeType: string;
	/** 文件扩展名（不含点） */
	extension: string;
	/** 上传文件名 */
	filename: string;
	/** 会话/请求级取消信号 */
	signal?: AbortSignal;
}

/** URL 上传结果 */
export interface UrlUploadResult {
	/** 公网地址 */
	url: string;
	/** 远端字节数 */
	bytes: number;
}

/** provider 原生文件上传器接口（测试可注入） */
export interface ProviderFileUploader {
	upload(input: ProviderFileUploadInput): Promise<ProviderFileUploadResult | null>;
	/** 执行远端删除（缺省表示该上传器不支持清理） */
	delete?(action: ProviderFileDeleteAction, signal?: AbortSignal): Promise<boolean>;
}

/** URL 上传器接口（测试可注入） */
export interface UrlUploader {
	/** 不可用原因（占位上传器：存在时上传恒失败，链路记录原因后继续回退） */
	unavailableReason?: string;
	upload(input: UrlUploadInput): Promise<UrlUploadResult | null>;
}

/** 运行时依赖（全部可注入，便于单测） */
export interface BlobBrokerDeps {
	/** 缓存与统计存储 */
	store: import('./store').BlobBrokerStore;
	/** 请求实现（缺省 globalThis.fetch） */
	fetchImpl?: typeof globalThis.fetch;
	/** 时钟（缺省 Date.now） */
	now?: () => number;
	/** 单次上传超时（毫秒） */
	timeoutMs?: number;
	/** 并发上传上限 */
	maxConcurrent?: number;
	/** provider 原生文件上传器（缺省真实实现） */
	providerFiles?: ProviderFileUploader;
	/** 自托管上传器（缺省真实实现） */
	selfHosted?: UrlUploader;
	/** 匿名图床上传器（缺省 0x0.st 实现） */
	anonymous?: UrlUploader;
}

/** 收集到的待改写图片位置描述 */
export interface CollectedImage {
	/** 内容哈希 */
	hash: string;
	/** 原始图片字节 */
	bytes: Buffer;
	/** 图片 MIME */
	mimeType: string;
	/** 原始 base64 文本字节数 */
	inlineBytes: number;
}
