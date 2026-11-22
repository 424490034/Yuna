/**
 * 语音运行时：进程内引擎选择、远端失败回退，以及守护进程不可用时回退进程内。
 * @jest-environment node
 */

import type { TtsVoiceParams } from '../../../../../../shared/ide/voiceTtsSettings';
import { createAbortError, type TtsEngine } from '../ttsEngines/types';
import {
	createInProcessSpeechTransport,
	createSpeechRuntime,
	type SpeechTransport,
} from '../speechRuntime';

/** 构造测试 profile */
function makeProfile(engine: TtsVoiceParams['engine']): TtsVoiceParams {
	return {
		engine,
		edgeVoice: 'zh-CN-XiaoxiaoNeural',
		localTtsModel: 'mms-en',
		localTtsVoice: '',
		systemVoice: '',
		rate: null,
		volume: 100,
	};
}

/** 构造可观测引擎 */
function makeEngine(overrides: Partial<TtsEngine> = {}): TtsEngine & { speak: jest.Mock } {
	const speak = overrides.speak ?? jest.fn().mockResolvedValue(undefined);
	return {
		speak: speak as TtsEngine['speak'] & jest.Mock,
		stop: overrides.stop ?? jest.fn(),
	};
}

describe('createInProcessSpeechTransport', () => {
	it('系统引擎直接朗读', async () => {
		const system = makeEngine();
		const transport = createInProcessSpeechTransport({ system });
		await transport.speak('你好', makeProfile('system'));
		expect(system.speak).toHaveBeenCalledWith(
			expect.objectContaining({ text: '你好', profile: expect.objectContaining({ engine: 'system' }) }),
		);
	});

	it('远端引擎失败回退系统语音', async () => {
		const system = makeEngine();
		const remote = makeEngine({
			speak: jest.fn().mockRejectedValue(new Error('remote down')),
		});
		const transport = createInProcessSpeechTransport({
			system,
			loadEngine: async () => remote,
			warn: () => undefined,
		});
		await transport.speak('告警', makeProfile('edge'));
		expect(remote.speak).toHaveBeenCalledTimes(1);
		expect(system.speak).toHaveBeenCalledTimes(1);
	});

	it('主动中断不回退', async () => {
		const system = makeEngine();
		const remote = makeEngine({
			speak: jest.fn().mockRejectedValue(createAbortError()),
		});
		const transport = createInProcessSpeechTransport({
			system,
			loadEngine: async () => remote,
			warn: () => undefined,
		});
		await expect(transport.speak('打断', makeProfile('local'))).resolves.toBeUndefined();
		expect(system.speak).not.toHaveBeenCalled();
	});

	it('导出合成音频且空文本返回空字节', async () => {
		const capture = jest.fn().mockResolvedValue(new Uint8Array([1, 2, 3]));
		const transport = createInProcessSpeechTransport({ capture });
		expect(await transport.capture('  ', makeProfile('system'))).toEqual(new Uint8Array(0));
		expect(await transport.capture('你好', makeProfile('edge'))).toEqual(new Uint8Array([1, 2, 3]));
		expect(capture).toHaveBeenCalledWith('你好', expect.objectContaining({ engine: 'edge' }));
	});
});

describe('createSpeechRuntime', () => {
	/** 构造可观测传输 */
	function makeTransport(): SpeechTransport & { speak: jest.Mock; stop: jest.Mock } {
		const speak = jest.fn().mockResolvedValue(undefined);
		return {
			speak,
			capture: jest.fn().mockResolvedValue(new Uint8Array([9])),
			stop: jest.fn(),
		} as SpeechTransport & { speak: jest.Mock; stop: jest.Mock };
	}

	it('优先使用守护进程传输', async () => {
		const daemon = makeTransport();
		const runtime = await createSpeechRuntime({ daemon: async () => daemon });
		expect(runtime.mode).toBe('daemon');
		await runtime.speak('你好', makeProfile('system'));
		expect(daemon.speak).toHaveBeenCalledTimes(1);
	});

	it('守护进程抛错时回退进程内', async () => {
		const inProcess = makeTransport();
		const errors: unknown[] = [];
		const runtime = await createSpeechRuntime({
			daemon: async () => {
				throw new Error('daemon unavailable');
			},
			inProcess: () => inProcess,
			onDaemonUnavailable: (error) => errors.push(error),
		});
		expect(runtime.mode).toBe('in-process');
		expect(errors).toHaveLength(1);
		await runtime.speak('回退', makeProfile('system'));
		expect(inProcess.speak).toHaveBeenCalledTimes(1);
	});

	it('守护进程返回空时回退进程内', async () => {
		const inProcess = makeTransport();
		const runtime = await createSpeechRuntime({
			daemon: async () => null,
			inProcess: () => inProcess,
		});
		expect(runtime.mode).toBe('in-process');
		runtime.stop();
		expect(inProcess.stop).toHaveBeenCalledTimes(1);
	});
});
