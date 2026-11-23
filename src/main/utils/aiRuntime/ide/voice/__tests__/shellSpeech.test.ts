/**
 * shell speech 宿主：配置判定、音色/语速解析、导出、取消与错误返回。
 * @jest-environment node
 */

import type { TtsVoiceParams } from '../../../../../../shared/ide/voiceTtsSettings';
import type { SpeechTransport } from '../speechRuntime';
import { createShellSpeechHost } from '../shellSpeech';

/** 构造测试 profile */
function makeProfile(overrides: Partial<TtsVoiceParams> = {}): TtsVoiceParams {
	return {
		engine: 'system',
		edgeVoice: 'zh-CN-XiaoxiaoNeural',
		localTtsModel: 'mms-en',
		localTtsVoice: '',
		systemVoice: '',
		rate: null,
		volume: 100,
		...overrides,
	};
}

/** 构造可观测传输 */
function makeTransport(): SpeechTransport & {
	speak: jest.Mock;
	capture: jest.Mock;
	stop: jest.Mock;
} {
	return {
		speak: jest.fn().mockResolvedValue(undefined),
		capture: jest.fn().mockResolvedValue(new Uint8Array([1, 2])),
		stop: jest.fn(),
	};
}

describe('ShellSpeechHost', () => {
	it('未配置语音时返回 configured=false 且不朗读', async () => {
		const transport = makeTransport();
		const host = createShellSpeechHost({ resolveProfile: () => makeProfile() }, { transport });
		const response = await host.handle({ op: 'speak', text: '你好' });
		expect(response).toEqual({ configured: false });
		expect(transport.speak).not.toHaveBeenCalled();
	});

	it('required 时未配置也接管', async () => {
		const transport = makeTransport();
		const host = createShellSpeechHost({ resolveProfile: () => makeProfile() }, { transport });
		const response = await host.handle({ op: 'speak', text: '你好', required: true });
		expect(response).toEqual({ configured: true });
		expect(transport.speak).toHaveBeenCalledWith('你好', expect.objectContaining({ engine: 'system' }));
	});

	it('按引擎返回音色列表', async () => {
		const transport = makeTransport();
		const host = createShellSpeechHost(
			{ resolveProfile: () => makeProfile({ engine: 'edge' }) },
			{ transport },
		);
		const response = await host.handle({ op: 'voices' });
		expect(response.configured).toBe(true);
		expect(response.voices?.some((voice) => voice.name === 'zh-CN-XiaoxiaoNeural')).toBe(true);
		expect(response.voices?.[0]?.locale).toBe('zh-CN');
	});

	it('匹配音色并换算语速', async () => {
		const transport = makeTransport();
		const host = createShellSpeechHost(
			{ resolveProfile: () => makeProfile({ engine: 'edge' }) },
			{ transport },
		);
		await host.handle({
			op: 'speak',
			text: '你好',
			voice: 'en-US-AriaNeural',
			rate: 87.5,
		});
		expect(transport.speak).toHaveBeenCalledWith(
			'你好',
			expect.objectContaining({ edgeVoice: 'en-US-AriaNeural', rate: -5 }),
		);
	});

	it('未知音色忽略且语速夹取上限', async () => {
		const transport = makeTransport();
		const host = createShellSpeechHost(
			{ resolveProfile: () => makeProfile({ engine: 'edge' }) },
			{ transport },
		);
		await host.handle({ op: 'speak', text: '你好', voice: 'not-a-voice', rate: 999 });
		expect(transport.speak).toHaveBeenCalledWith(
			'你好',
			expect.objectContaining({ edgeVoice: 'zh-CN-XiaoxiaoNeural', rate: 10 }),
		);
	});

	it('capture 导出 WAV 字节', async () => {
		const transport = makeTransport();
		const host = createShellSpeechHost(
			{ resolveProfile: () => makeProfile({ engine: 'local', localTtsModel: 'kokoro' }) },
			{ transport },
		);
		const response = await host.handle({ op: 'speak', text: '导出', capture: true });
		expect(response).toEqual({ configured: true, audio: new Uint8Array([1, 2]), format: 'wav' });
		expect(transport.capture).toHaveBeenCalledTimes(1);
	});

	it('失败以 error 数据返回', async () => {
		const transport = makeTransport();
		transport.speak.mockRejectedValue(new Error('合成失败'));
		const host = createShellSpeechHost(
			{ resolveProfile: () => makeProfile({ engine: 'edge' }) },
			{ transport },
		);
		const response = await host.handle({ op: 'speak', text: '你好' });
		expect(response).toEqual({ configured: true, error: '合成失败' });
	});

	it('cancel 中断传输', async () => {
		const transport = makeTransport();
		const host = createShellSpeechHost({ resolveProfile: () => makeProfile() }, { transport });
		const response = await host.handle({ op: 'cancel', id: 7 });
		expect(response).toEqual({ configured: true });
		expect(transport.stop).toHaveBeenCalledTimes(1);
	});
});
