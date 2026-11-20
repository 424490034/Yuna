/**
 * discussionVoiceSecrets 测试 — 语音讨论 apiKey 加密落盘、解密回读与旧明文迁移。
 */

const mockSafeStorage = {
	isEncryptionAvailable: jest.fn(() => true),
	encryptString: jest.fn((raw: string) => Buffer.from(`enc:${raw}`, 'utf8')),
	decryptString: jest.fn((buffer: Buffer) =>
		buffer.toString('utf8').replace(/^enc:/, ''),
	),
};

jest.mock('electron', () => ({
	app: {
		getPath: () => '/tmp',
		getVersion: () => '0.0.0-test',
		isReady: () => true,
	},
	safeStorage: mockSafeStorage,
}));

import {
	decodeDiscussionVoiceSettingsKeys,
	encryptDiscussionVoiceKeysInSettings,
} from '../discussionVoiceSecrets';

beforeEach(() => {
	mockSafeStorage.isEncryptionAvailable.mockReturnValue(true);
	mockSafeStorage.encryptString.mockClear();
	mockSafeStorage.decryptString.mockClear();
});

/** 读取迁移结果中的 stt apiKey */
function readSttKey(settings: Record<string, unknown>): unknown {
	const domain = settings.discussionVoice as Record<string, unknown> | undefined;
	const stt = domain?.stt as Record<string, unknown> | undefined;
	return stt?.apiKey;
}

/** 读取迁移结果中的 tts apiKey */
function readTtsKey(settings: Record<string, unknown>): unknown {
	const domain = settings.discussionVoice as Record<string, unknown> | undefined;
	const tts = domain?.tts as Record<string, unknown> | undefined;
	return tts?.apiKey;
}

describe('encryptDiscussionVoiceKeysInSettings', () => {
	it('明文 stt/tts apiKey 加密为 safe: 密文且不残留明文', () => {
		const result = encryptDiscussionVoiceKeysInSettings({
			discussionVoice: {
				stt: { mode: 'online', apiKey: 'stt-plain-key' },
				tts: { mode: 'online', apiKey: 'tts-plain-key' },
			},
		});
		expect(result.changed).toBe(true);
		expect(result.error).toBeUndefined();
		expect(String(readSttKey(result.settings)).startsWith('safe:')).toBe(true);
		expect(String(readTtsKey(result.settings)).startsWith('safe:')).toBe(true);
		expect(JSON.stringify(result.settings)).not.toContain('stt-plain-key');
		expect(JSON.stringify(result.settings)).not.toContain('tts-plain-key');
	});

	it('解密后还原明文（写→存→读往返）', () => {
		const result = encryptDiscussionVoiceKeysInSettings({
			discussionVoice: {
				stt: { mode: 'online', apiKey: 'round-trip-key' },
				tts: { mode: 'online', apiKey: 'round-trip-key' },
			},
		});
		expect(readSttKey(result.settings)).not.toBe('round-trip-key');
		expect(readTtsKey(result.settings)).not.toBe('round-trip-key');
		const decoded = decodeDiscussionVoiceSettingsKeys(
			(result.settings.discussionVoice as Record<string, unknown>),
		) as Record<string, unknown>;
		const stt = decoded.stt as Record<string, unknown>;
		const tts = decoded.tts as Record<string, unknown>;
		expect(stt.apiKey).toBe('round-trip-key');
		expect(tts.apiKey).toBe('round-trip-key');
	});

	it('已加密值幂等保持（二次迁移不再变化）', () => {
		const first = encryptDiscussionVoiceKeysInSettings({
			discussionVoice: { stt: { apiKey: 'idem-key' } },
		});
		const second = encryptDiscussionVoiceKeysInSettings(first.settings);
		expect(second.changed).toBe(false);
		expect(second.settings).toBe(first.settings);
	});

	it('空 apiKey 与缺域时不迁移', () => {
		const withEmpty = encryptDiscussionVoiceKeysInSettings({
			discussionVoice: { stt: { apiKey: '' } },
		});
		expect(withEmpty.changed).toBe(false);
		const withoutDomain = encryptDiscussionVoiceKeysInSettings({ language: 'zh-CN' });
		expect(withoutDomain.changed).toBe(false);
		expect(withoutDomain.settings).toBe(withoutDomain.settings);
	});

	it('safeStorage 不可用时明确失败且原值保持', () => {
		mockSafeStorage.isEncryptionAvailable.mockReturnValue(false);
		const result = encryptDiscussionVoiceKeysInSettings({
			discussionVoice: { stt: { apiKey: 'new-plain-key' } },
		});
		expect(result.changed).toBe(false);
		expect(result.error).toBe('safe-storage-unavailable');
		expect(readSttKey(result.settings)).toBe('new-plain-key');
	});

	it('plain: 标注旧值在 safeStorage 可用时升级为密文', () => {
		const plain = `plain:${Buffer.from('legacy-key', 'utf8').toString('base64')}`;
		const result = encryptDiscussionVoiceKeysInSettings({
			discussionVoice: { tts: { apiKey: plain } },
		});
		expect(result.changed).toBe(true);
		expect(String(readTtsKey(result.settings)).startsWith('safe:')).toBe(true);
		const decoded = decodeDiscussionVoiceSettingsKeys(
			(result.settings.discussionVoice as Record<string, unknown>),
		) as Record<string, unknown>;
		expect((decoded.tts as Record<string, unknown>).apiKey).toBe('legacy-key');
	});
});

describe('decodeDiscussionVoiceSettingsKeys', () => {
	it('safe: 密文解密为明文', () => {
		const encoded = `safe:${Buffer.from('enc:safe-key', 'utf8').toString('base64')}`;
		const decoded = decodeDiscussionVoiceSettingsKeys({
			stt: { apiKey: encoded },
			tts: { apiKey: '' },
		}) as Record<string, unknown>;
		expect((decoded.stt as Record<string, unknown>).apiKey).toBe('safe-key');
	});

	it('旧版明文原样透传（兼容历史数据）', () => {
		const decoded = decodeDiscussionVoiceSettingsKeys({
			stt: { apiKey: 'legacy-plain-key' },
		}) as Record<string, unknown>;
		expect((decoded.stt as Record<string, unknown>).apiKey).toBe('legacy-plain-key');
	});

	it('非对象入参原样返回', () => {
		expect(decodeDiscussionVoiceSettingsKeys(undefined)).toBeUndefined();
		const raw = 'broken';
		expect(decodeDiscussionVoiceSettingsKeys(raw)).toBe(raw);
	});
});
