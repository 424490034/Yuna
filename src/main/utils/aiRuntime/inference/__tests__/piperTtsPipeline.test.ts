/**
 * Piper 中文 pipeline 纯逻辑测试：拼音转换与音素 id 映射。
 */

jest.mock('onnxruntime-node', () => ({
	InferenceSession: { create: jest.fn() },
	Tensor: jest.fn(),
}))

jest.mock('espeak-ng', () => ({
	__esModule: true,
	default: jest.fn(),
}))

import { buildPhonemeIds, textToPinyin } from '../piperTtsPipeline'
import type { PiperVoiceConfig } from '../piperVoiceModel'

/** 构造最小音色配置 */
function makeConfig(): PiperVoiceConfig {
	return {
		audio: { sample_rate: 22050 },
		inference: { noise_scale: 0.6, length_scale: 1, noise_w: 0.8 },
		phoneme_id_map: {
			'^': [1],
			$: [2],
			_: [0],
			n: [10],
			i: [11],
		},
	}
}

describe('Piper 中文 pipeline', () => {
	it('汉字转为带声调数字的拼音，并归一化中文标点', () => {
		const converted = textToPinyin('你好，世界。');
		expect(converted).toContain('ni3');
		expect(converted).toContain('hao3');
		expect(converted).not.toContain('，');
		expect(converted).not.toContain('。');
	});

	it('音素按配置映射为 BOS + 音素/PAD + EOS，并跳过未知音素', () => {
		expect(buildPhonemeIds(makeConfig(), ['n', 'x', 'i'])).toEqual([1, 10, 0, 11, 0, 2]);
	});

	it('全部音素不在映射表内时抛错', () => {
		expect(() => buildPhonemeIds(makeConfig(), ['x'])).toThrow('Piper 中文音素为空');
	});
});
