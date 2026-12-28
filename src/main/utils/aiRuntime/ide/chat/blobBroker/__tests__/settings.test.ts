/**
 * blobBroker/settings 测试 — 设置解析、缺省值与非法值归一。
 */

import {
	DEFAULT_BLOB_BROKER_SETTINGS,
	DEFAULT_CACHE_CAPACITY_BYTES,
	DEFAULT_SELF_HOSTED,
	normalizeBlobBrokerSettings,
	normalizeUploaderPriority,
	resolveBlobBrokerSettings,
} from '../settings';

describe('blobBroker settings', () => {
	it('缺省关闭并保留完整缺省值', () => {
		expect(DEFAULT_BLOB_BROKER_SETTINGS.enabled).toBe(false);
		expect(DEFAULT_BLOB_BROKER_SETTINGS.priority).toEqual([
			'provider-files',
			'self-hosted',
		]);
		expect(DEFAULT_BLOB_BROKER_SETTINGS.cacheCapacityBytes).toBe(
			DEFAULT_CACHE_CAPACITY_BYTES,
		);
		expect(DEFAULT_BLOB_BROKER_SETTINGS.selfHosted).toEqual(DEFAULT_SELF_HOSTED);
	});

	it('解析合法设置并去重优先级', () => {
		const parsed = normalizeBlobBrokerSettings({
			enabled: true,
			priority: ['self-hosted', 'anonymous', 'self-hosted', 'bad'],
			providerFiles: { openai: false, anthropic: true },
			selfHosted: {
				endpoint: ' https://upload.example/v1 ',
				token: ' secret ',
				fieldName: ' image ',
			},
			cacheCapacityBytes: 1024,
			ttlHours: 2,
		});
		expect(parsed.enabled).toBe(true);
		expect(parsed.priority).toEqual(['self-hosted', 'anonymous']);
		expect(parsed.providerFiles).toEqual({ openai: false, anthropic: true });
		expect(parsed.selfHosted).toEqual({
			endpoint: 'https://upload.example/v1',
			token: ' secret ',
			fieldName: 'image',
		});
		expect(parsed.cacheCapacityBytes).toBe(1024);
		expect(parsed.ttlHours).toBe(2);
	});

	it('非法优先级回落缺省顺序', () => {
		expect(normalizeUploaderPriority(['bad', 1, null])).toEqual([
			'provider-files',
			'self-hosted',
		]);
		expect(normalizeUploaderPriority('self-hosted')).toEqual([
			'provider-files',
			'self-hosted',
		]);
	});

	it('非法容量与 TTL 回落缺省', () => {
		const parsed = normalizeBlobBrokerSettings({
			cacheCapacityBytes: -1,
			ttlHours: Number.NaN,
		});
		expect(parsed.cacheCapacityBytes).toBe(DEFAULT_CACHE_CAPACITY_BYTES);
		expect(parsed.ttlHours).toBe(DEFAULT_BLOB_BROKER_SETTINGS.ttlHours);
	});

	it('providerFiles 只配置一个提供商时另一个保持默认开启，与设置页口径一致', () => {
		expect(normalizeBlobBrokerSettings({ providerFiles: { openai: false } }).providerFiles).toEqual({
			openai: false,
			anthropic: true,
		});
	});

	it('从设置快照读取 agent.blobBroker', () => {
		const parsed = resolveBlobBrokerSettings({
			settingsRoot: {
				agent: { blobBroker: { enabled: true, ttlHours: 3 } },
			},
		});
		expect(parsed.enabled).toBe(true);
		expect(parsed.ttlHours).toBe(3);
	});

	it('设置快照缺失时回落关闭', () => {
		expect(resolveBlobBrokerSettings({ settingsRoot: {} }).enabled).toBe(false);
	});
});
