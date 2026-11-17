/**
 * imageAttachmentContract — 附件图片契约 SPI（洋葱圈契约环）。
 *
 * 依赖规则：模型请求构造（aiRuntime 内环）只依赖本契约接口；
 * 各附件存储（agent 附件 / yuna IDE 附件）作为外环适配器实现同一接口并在组装时注册。
 * 新增存储形态 = 注册新适配器，内环与既有适配器零改动（开闭原则）。
 */

import type { ProviderImageBudgetIdentity } from './providerImageBudgetCore';

/** 附件读取运行时选项（按本轮 provider 能力收紧图片预算） */
export interface ImageAttachmentResolveOptions {
	/** 本轮模型 provider 身份（已知宿主按各自预算预处理） */
	providerIdentity?: ProviderImageBudgetIdentity;
}

/** 附件图片读取决议：dataUrl=null 表示不承接或读取失败（调用方落占位文案） */
export type ImageAttachmentResolution = {
	/** 内联 dataUrl（发送前已按 provider 限制压缩）；null=读取失败 */
	dataUrl: string | null;
	/** 附加时缓存 sha256 与磁盘当前内容不符（附件在附加后被修改） */
	stale: boolean;
};

/** 附件适配器：按 relPath 前缀承接读取（可见即可操作的唯一契约面） */
export interface ImageAttachmentAdapter {
	/** 本适配器承接的 relPath 前缀（含尾斜杠，如 '.yuna/attachments/'） */
	prefix: string;
	/** 读取附件为内联 dataUrl（发送前压缩）；文件缺失/不可读时 dataUrl=null */
	resolveDataUrl(
		relPath: string,
		expectedSha256?: string,
		options?: ImageAttachmentResolveOptions,
	): Promise<ImageAttachmentResolution>;
}

/** 已注册适配器（prefix → adapter；同前缀重注册覆盖） */
const adaptersByPrefix = new Map<string, ImageAttachmentAdapter>();

/** 注册附件适配器（模块组装期调用；同前缀重注册覆盖旧适配器） */
export function registerImageAttachmentAdapter(adapter: ImageAttachmentAdapter): void {
	adaptersByPrefix.set(adapter.prefix, adapter);
}

/** 清空注册表（仅测试使用；生产注册表随进程生命周期存续） */
export function resetImageAttachmentAdaptersForTest(): void {
	adaptersByPrefix.clear();
}

/**
 * 按最长前缀匹配路由到适配器读取附件图片；
 * 无命中前缀（未注册存储形态）返回诚实空结果
 */
export async function resolveImageAttachmentDataUrl(
	relPath: string,
	expectedSha256?: string,
	options?: ImageAttachmentResolveOptions,
): Promise<ImageAttachmentResolution> {
	let best: ImageAttachmentAdapter | null = null;
	let bestLength = -1;
	for (const [prefix, adapter] of adaptersByPrefix) {
		if (relPath.startsWith(prefix) && prefix.length > bestLength) {
			best = adapter;
			bestLength = prefix.length;
		}
	}
	if (!best) {
		return { dataUrl: null, stale: false };
	}
	return best.resolveDataUrl(relPath, expectedSha256, options);
}
