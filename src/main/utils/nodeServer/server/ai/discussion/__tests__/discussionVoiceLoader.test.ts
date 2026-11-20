/**
 * discussionVoiceLoader 测试 — settings 存储 safe: 密文时引擎侧读到明文 apiKey。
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

// info loader 经 getIdeYunaSettingsStore 取 globalThis 单例，测试直接向同一实例写入
import { StoreStorageKey } from '../../../../../../consts';
import { loadDiscussionVoiceSettings } from '../discussionVoiceLoader';
import { getIdeYunaSettingsStore } from '../../../../../aiRuntime/ide/chat/ideYunaSettingsStore';

/** loader 使用的设置存储单例（electron-store mock） */
const storeInstance = getIdeYunaSettingsStore();

/** 按 mock safeStorage 语义构造 safe: 密文（encryptString 加 enc: 前缀） */
function safeValue(raw: string): string {
	return `safe:${Buffer.from(`enc:${raw}`, 'utf8').toString('base64')}`;
}

beforeEach(() => {
	mockSafeStorage.isEncryptionAvailable.mockReturnValue(true);
	storeInstance.set(StoreStorageKey.IdeYunaSettingsStore, undefined);
});

describe('discussionVoiceLoader apiKey 解密', () => {
	it('存储 safe: 密文时 loader 返回明文 apiKey', () => {
		storeInstance.set(StoreStorageKey.IdeYunaSettingsStore, {
			discussionVoice: {
				stt: { mode: 'online', apiKey: safeValue('stt-plain') },
				tts: { mode: 'online', apiKey: safeValue('tts-plain') },
			},
		});
		const settings = loadDiscussionVoiceSettings();
		expect(settings.stt.apiKey).toBe('stt-plain');
		expect(settings.tts.apiKey).toBe('tts-plain');
	});

	it('存储旧版明文时 loader 原样返回（历史数据兼容）', () => {
		storeInstance.set(StoreStorageKey.IdeYunaSettingsStore, {
			discussionVoice: {
				stt: { mode: 'online', apiKey: 'legacy-direct-plain' },
				tts: { mode: 'online', apiKey: '' },
			},
		});
		const settings = loadDiscussionVoiceSettings();
		expect(settings.stt.apiKey).toBe('legacy-direct-plain');
		expect(settings.tts.apiKey).toBe('');
	});

	it('无 discussionVoice 域时回落默认值', () => {
		storeInstance.set(StoreStorageKey.IdeYunaSettingsStore, { language: 'zh-CN' });
		const settings = loadDiscussionVoiceSettings();
		expect(settings.stt.apiKey).toBe('');
		expect(settings.tts.mode).toBe('system');
	});
});
