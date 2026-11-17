/**
 * blobBroker/secretStorage 测试 — 自托管令牌加解密往返、降级与旧明文迁移。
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
	decodeBlobBrokerSecret,
	encodeBlobBrokerSecret,
	encryptBlobBrokerSelfHostedTokenInSettings,
	PLAIN_SECRET_PREFIX,
	SAFE_SECRET_PREFIX,
} from '../secretStorage';
import { normalizeBlobBrokerSettings } from '../settings';

beforeEach(() => {
	mockSafeStorage.isEncryptionAvailable.mockReturnValue(true);
	mockSafeStorage.encryptString.mockClear();
	mockSafeStorage.decryptString.mockClear();
});

describe('blobBroker secretStorage', () => {
	it('safeStorage 可用时加密落盘并可解密还原', () => {
		const encoded = encodeBlobBrokerSecret('secret-token');
		expect(encoded.encrypted).toBe(true);
		expect(encoded.value.startsWith(SAFE_SECRET_PREFIX)).toBe(true);
		expect(encoded.value).not.toContain('secret-token');
		expect(decodeBlobBrokerSecret(encoded.value)).toBe('secret-token');
	});

	it('safeStorage 不可用时明确失败，禁止明文落盘', () => {
		mockSafeStorage.isEncryptionAvailable.mockReturnValue(false);
		const encoded = encodeBlobBrokerSecret('secret-token');
		expect(encoded).toEqual({
			value: '',
			encrypted: false,
			error: 'safe-storage-unavailable',
		});
		const migration = encryptBlobBrokerSelfHostedTokenInSettings({
			agent: {
				blobBroker: {
					selfHosted: { endpoint: 'https://upload.example', token: 'new-plain-token' },
				},
			},
		});
		expect(migration.changed).toBe(false);
		expect(migration.error).toBe('safe-storage-unavailable');
	});

	it('加密失败时返回错误而不是降级写明码', () => {
		mockSafeStorage.encryptString.mockImplementationOnce(() => {
			throw new Error('encrypt failed');
		});
		const encoded = encodeBlobBrokerSecret('secret-token');
		expect(encoded).toEqual({
			value: '',
			encrypted: false,
			error: 'encrypt-failed',
		});
	});

	it('旧版明文令牌按原值读取', () => {
		expect(decodeBlobBrokerSecret('legacy-plain-token')).toBe('legacy-plain-token');
	});

	it('设置迁移把旧明文自动加密且幂等', () => {
		const raw = {
			agent: {
				blobBroker: {
					selfHosted: { endpoint: 'https://upload.example', token: 'legacy-token' },
				},
			},
		};
		const first = encryptBlobBrokerSelfHostedTokenInSettings(raw);
		expect(first.changed).toBe(true);
		const token = (
			((first.settings.agent as Record<string, unknown>).blobBroker as Record<
				string,
				unknown
			>).selfHosted as Record<string, unknown>
		).token;
		expect(typeof token).toBe('string');
		expect(String(token).startsWith(SAFE_SECRET_PREFIX)).toBe(true);
		expect(decodeBlobBrokerSecret(String(token))).toBe('legacy-token');
		const second = encryptBlobBrokerSelfHostedTokenInSettings(first.settings);
		expect(second.changed).toBe(false);
		expect(second.settings).toBe(first.settings);
	});

	it('safeStorage 恢复可用时把 plain 标注升级为密文', () => {
		const plain = `${PLAIN_SECRET_PREFIX}${Buffer.from('upgrade-token', 'utf8').toString('base64')}`;
		const result = encryptBlobBrokerSelfHostedTokenInSettings({
			agent: { blobBroker: { selfHosted: { token: plain } } },
		});
		expect(result.changed).toBe(true);
		const token = (
			((result.settings.agent as Record<string, unknown>).blobBroker as Record<
				string,
				unknown
			>).selfHosted as Record<string, unknown>
		).token;
		expect(String(token).startsWith(SAFE_SECRET_PREFIX)).toBe(true);
		expect(decodeBlobBrokerSecret(String(token))).toBe('upgrade-token');
	});

	it('运行时设置解析时解密令牌', () => {
		const encoded = encodeBlobBrokerSecret('runtime-token');
		const parsed = normalizeBlobBrokerSettings({
			enabled: true,
			selfHosted: { endpoint: 'https://upload.example', token: encoded.value },
		});
		expect(parsed.selfHosted.token).toBe('runtime-token');
	});
});
