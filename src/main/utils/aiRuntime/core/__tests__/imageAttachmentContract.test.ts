/**
 * imageAttachmentContract 测试 — 附件契约 SPI 与前缀路由注册表（洋葱圈契约环）。
 *
 * 覆盖：最长前缀路由、未知前缀诚实空结果、同前缀重注册覆盖、
 * 适配器参数透传（relPath/sha256）、空注册表行为。
 */

import {
	registerImageAttachmentAdapter,
	resolveImageAttachmentDataUrl,
	resetImageAttachmentAdaptersForTest,
	type ImageAttachmentAdapter,
	type ImageAttachmentResolveOptions,
} from '../imageAttachmentContract';

/** 构造测试适配器（记录调用入参，返回固定决议） */
function makeAdapter(
	prefix: string,
	dataUrl: string | null,
	stale = false,
): ImageAttachmentAdapter & {
	calls: Array<{
		relPath: string;
		sha256?: string;
		options?: ImageAttachmentResolveOptions;
	}>;
} {
	const calls: Array<{
		relPath: string;
		sha256?: string;
		options?: ImageAttachmentResolveOptions;
	}> = [];
	return {
		prefix,
		calls,
		async resolveDataUrl(
			relPath: string,
			expectedSha256?: string,
			options?: ImageAttachmentResolveOptions,
		) {
			calls.push({
				relPath,
				...(expectedSha256 ? { sha256: expectedSha256 } : {}),
				...(options ? { options } : {}),
			});
			return { dataUrl, stale };
		},
	};
}

beforeEach(() => {
	resetImageAttachmentAdaptersForTest();
});

describe('registerImageAttachmentAdapter 注册表', () => {
	it('同前缀重注册覆盖旧适配器（不重复路由）', async () => {
		const first = makeAdapter('.yuna/a/', 'first');
		const second = makeAdapter('.yuna/a/', 'second');
		registerImageAttachmentAdapter(first);
		registerImageAttachmentAdapter(second);
		const r = await resolveImageAttachmentDataUrl('.yuna/a/x.png');
		expect(r?.dataUrl).toBe('second');
		expect(first.calls).toHaveLength(0);
		expect(second.calls).toHaveLength(1);
	});
});

describe('resolveImageAttachmentDataUrl 前缀路由', () => {
	it('最长前缀匹配：ide 前缀命中 yuna 适配器而非共享父前缀', async () => {
		const legacy = makeAdapter('.yuna/attachments/', 'legacy');
		const yuna = makeAdapter('.yuna/ide-attachments/', 'yuna');
		registerImageAttachmentAdapter(legacy);
		registerImageAttachmentAdapter(yuna);
		const rIde = await resolveImageAttachmentDataUrl('.yuna/ide-attachments/a.png');
		expect(rIde?.dataUrl).toBe('yuna');
		const rLegacy = await resolveImageAttachmentDataUrl('.yuna/attachments/b.png');
		expect(rLegacy?.dataUrl).toBe('legacy');
	});

	it('未知前缀返回诚实空结果（dataUrl=null）', async () => {
		registerImageAttachmentAdapter(makeAdapter('.yuna/attachments/', 'legacy'));
		const r = await resolveImageAttachmentDataUrl('.other/x.png');
		expect(r).toEqual({ dataUrl: null, stale: false });
	});

	it('空注册表返回诚实空结果', async () => {
		const r = await resolveImageAttachmentDataUrl('.yuna/attachments/x.png');
		expect(r).toEqual({ dataUrl: null, stale: false });
	});

	it('透传 relPath 与 expectedSha256 给适配器', async () => {
		const adapter = makeAdapter('.yuna/attachments/', 'ok');
		registerImageAttachmentAdapter(adapter);
		await resolveImageAttachmentDataUrl('.yuna/attachments/x.png', 'sha-abc');
		expect(adapter.calls[0]).toEqual({ relPath: '.yuna/attachments/x.png', sha256: 'sha-abc' });
	});

	it('stale 标记随适配器决议透传', async () => {
		registerImageAttachmentAdapter(makeAdapter('.yuna/attachments/', 'ok', true));
		const r = await resolveImageAttachmentDataUrl('.yuna/attachments/x.png');
		expect(r?.stale).toBe(true);
	});

	it('provider 预算身份透传给适配器', async () => {
		const adapter = makeAdapter('.yuna/attachments/', 'ok');
		registerImageAttachmentAdapter(adapter);
		const providerIdentity = {
			vendorId: 'factory-droid',
			apiProtocol: 'openai-completions',
			baseUrl: 'https://api.factory.ai/v1',
		};
		await resolveImageAttachmentDataUrl('.yuna/attachments/x.png', undefined, {
			providerIdentity,
		});
		expect(adapter.calls[0]?.options).toEqual({ providerIdentity });
	});
});
