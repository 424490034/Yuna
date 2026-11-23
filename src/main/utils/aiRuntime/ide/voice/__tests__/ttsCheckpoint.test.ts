/**
 * 本地 TTS 检查点：就绪校验、安装重试、失败抛出与遗留缓存清理。
 * @jest-environment node
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
	defaultObsoleteTtsCaches,
	ensureTtsCheckpoint,
	getTtsModelDir,
} from '../ttsCheckpoint';

/** 创建临时模型根目录（tts 子目录，避免污染系统临时目录的兄弟目录） */
function makeModelsDir(): { root: string; modelsDir: string } {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tts-checkpoint-'));
	const modelsDir = path.join(root, 'tts');
	fs.mkdirSync(modelsDir, { recursive: true });
	return { root, modelsDir };
}

describe('ensureTtsCheckpoint', () => {
	it('已就绪时跳过安装并清理遗留缓存', async () => {
		const { root, modelsDir } = makeModelsDir();
		const obsolete = path.join(modelsDir, 'onnx-community_Kokoro-82M-v1.0-ONNX');
		const runtime = path.join(root, 'tts-runtime');
		fs.mkdirSync(obsolete, { recursive: true });
		fs.mkdirSync(runtime, { recursive: true });
		const install = jest.fn();
		try {
			const dir = await ensureTtsCheckpoint('kokoro', {
				modelsDir,
				isReady: async () => true,
				install,
			});
			expect(dir).toBe(getTtsModelDir(modelsDir, 'kokoro'));
			expect(install).not.toHaveBeenCalled();
			expect(fs.existsSync(obsolete)).toBe(false);
			expect(fs.existsSync(runtime)).toBe(false);
		} finally {
			fs.rmSync(root, { recursive: true, force: true });
		}
	});

	it('未就绪时安装并重新校验', async () => {
		const { root, modelsDir } = makeModelsDir();
		let ready = false;
		const install = jest.fn().mockImplementation(async () => {
			ready = true;
		});
		try {
			const dir = await ensureTtsCheckpoint('mms-en', {
				modelsDir,
				isReady: async () => ready,
				install,
			});
			expect(dir).toBe(getTtsModelDir(modelsDir, 'mms-en'));
			expect(install).toHaveBeenCalledTimes(1);
		} finally {
			fs.rmSync(root, { recursive: true, force: true });
		}
	});

	it('安装后仍未就绪时抛错', async () => {
		const { root, modelsDir } = makeModelsDir();
		try {
			await expect(
				ensureTtsCheckpoint('mms-en', {
					modelsDir,
					isReady: async () => false,
					install: async () => undefined,
				}),
			).rejects.toThrow(/检查点未就绪/);
		} finally {
			fs.rmSync(root, { recursive: true, force: true });
		}
	});

	it('遗留缓存只包含不再使用的目录', () => {
		expect(defaultObsoleteTtsCaches('/x/tts')).toEqual([
			path.join('/x/tts', 'onnx-community_Kokoro-82M-v1.0-ONNX'),
			path.join('/x', 'tts-runtime'),
		]);
	});
});
