/**
 * speech 帧协议：JSON/PCM 编解码、分块解析、参数校验与背压写帧。
 * @jest-environment node
 */

import {
	decodeMessage,
	encodeFrame,
	encodeMessage,
	FrameDecoder,
	FrameWriter,
	parseSpeechUnitParams,
	type SpeechFrame,
} from '../speechFrames';

/** 解码一段完整字节流 */
function decodeAll(bytes: Uint8Array): SpeechFrame[] {
	const decoder = new FrameDecoder();
	const frames: SpeechFrame[] = [];
	decoder.push(bytes, (frame) => frames.push(frame));
	return frames;
}

describe('speechFrames', () => {
	it('JSON 帧往返并支持逐字节分块', () => {
		const encoded = encodeFrame({ type: 'ping', id: '1' });
		const decoder = new FrameDecoder();
		const frames: SpeechFrame[] = [];
		for (const byte of encoded) {
			decoder.push(new Uint8Array([byte]), (frame) => frames.push(frame));
		}
		expect(frames).toEqual([{ header: { type: 'ping', id: '1' } }]);
	});

	it('Float32 采样经 PCM 帧往返', () => {
		const samples = new Float32Array([0.1, -0.25, 0.5]);
		const frame = decodeAll(encodeMessage({ type: 'audio', id: 'a', pcm: samples }))[0]!;
		expect(frame.header).toEqual({ type: 'audio', id: 'a', $pcm: 'pcm' });
		const message = decodeMessage<{ type: string; id: string; pcm: Float32Array }>(frame);
		expect(message.type).toBe('audio');
		expect(message.id).toBe('a');
		expect(Array.from(message.pcm)).toEqual(Array.from(samples));
	});

	it('分块解析一个 JSON 帧与一个 PCM 帧', () => {
		const json = encodeFrame({ type: 'pong' });
		const pcm = encodeMessage({ type: 'audio', pcm: new Float32Array([1, 2]) });
		const merged = new Uint8Array(json.length + pcm.length);
		merged.set(json, 0);
		merged.set(pcm, json.length);
		const frames = decodeAll(merged);
		expect(frames).toHaveLength(2);
		expect(frames[0]!.header).toEqual({ type: 'pong' });
		expect(frames[1]!.payload).toBeDefined();
	});

	it('损坏帧抛出异常', () => {
		const bad = new Uint8Array([0, 0, 0, 0, 9]);
		expect(() => decodeAll(bad)).toThrow(/空帧/);
	});

	it('校验 speech 单元参数', () => {
		const params = { command: ['node', '-e', '1'], cwd: '/tmp', env: { A: '1' } };
		expect(parseSpeechUnitParams(params)).toEqual(params);
		expect(() => parseSpeechUnitParams({ command: [], cwd: '/tmp', env: {} })).toThrow();
		expect(() => parseSpeechUnitParams({ command: ['node'], cwd: 1, env: {} })).toThrow();
		expect(() => parseSpeechUnitParams({ command: ['node'], cwd: '/tmp', env: { A: 1 } })).toThrow();
	});

	it('背压期间排队并在排空后续写', async () => {
		const sent: Uint8Array[] = [];
		let blocked = true;
		let release = (): void => undefined;
		const blockedPromise = new Promise<void>((resolve) => {
			release = resolve;
		});
		const writer = new FrameWriter({
			send(data) {
				sent.push(data);
				return !blocked;
			},
			drained: () => blockedPromise,
		});
		writer.write(encodeFrame({ type: 'one' }));
		writer.write(encodeFrame({ type: 'two' }));
		expect(sent).toHaveLength(1);
		blocked = false;
		release();
		await writer.flushed();
		expect(sent).toHaveLength(2);
	});
});
