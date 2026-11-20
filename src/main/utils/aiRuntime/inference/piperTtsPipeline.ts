/**
 * Piper 中文 TTS pipeline
 *
 * 口径：
 * - 汉字先转带声调数字的拼音，再交给 espeak-ng（cmn）生成 IPA 音素；
 * - 按音色配置的 phoneme_id_map 转 id，交给 onnxruntime-node 推理；
 * - 返回与 transformers pipeline 相同的音频形状，复用本地 TTS 的缓存/变速/播放。
 */

import { randomUUID } from 'node:crypto'

import * as ort from 'onnxruntime-node'
import { pinyin } from 'pinyin-pro'
import type ESpeakNgFactory from 'espeak-ng'

import type { LocalTtsModelId } from '../../../../shared/ide/localVoiceModels'
import { TtsEngineError, toErrorMessage } from '../ide/voice/ttsEngines/types'
import type { VoiceProgressHandler } from './localVoicePipeline'
import {
	ensurePiperVoiceFiles,
	isPiperVoiceReady,
	piperVoicePaths,
	readPiperVoiceConfig,
	type PiperVoiceConfig,
} from './piperVoiceModel'

/** 中文标点统一转 ASCII，espeak 对中文标点支持不稳定 */
const PUNCTUATION_MAP: Record<string, string> = {
	'，': ', ',
	'。': '. ',
	'！': '! ',
	'？': '? ',
	'；': '; ',
	'：': ': ',
	'、': ', ',
	'（': ' (',
	'）': ') ',
	'“': '"',
	'”': '"',
	'‘': "'",
	'’': "'",
}

/** 推理会话缓存（按 ONNX 路径） */
const sessions = new Map<string, Promise<ort.InferenceSession>>()

/** 汉字转带声调数字的拼音 */
export function textToPinyin(text: string): string {
	const converted = pinyin(text, {
		toneType: 'num',
		type: 'string',
		nonZh: 'consecutive',
	})
	let normalized = converted
	for (const [from, to] of Object.entries(PUNCTUATION_MAP)) {
		normalized = normalized.split(from).join(to)
	}
	return normalized.replace(/\s+/g, ' ').trim()
}

/** 调用 espeak-ng 生成音素序列 */
export async function phonemizePinyin(text: string): Promise<string[]> {
	const mod = (await import('espeak-ng')) as unknown as { default: typeof ESpeakNgFactory }
	const outFile = `piper-${randomUUID()}`
	const espeak = await mod.default({
		arguments: ['--phonout', outFile, '--sep=', '-q', '-b=1', '--ipa=3', '-v', 'cmn', text],
	})
	try {
		const raw = espeak.FS.readFile(outFile, { encoding: 'utf8' })
		return [...raw.replace(/\u200d/g, '').replace(/\s+/g, ' ').trim()].filter(
			(char) => char.trim() !== '',
		)
	} finally {
		try {
			espeak.FS.unlink(outFile)
		} catch {
			// info 虚拟文件已被清理
		}
	}
}

/** 释放已加载的 Piper ONNX 会话 */
export function disposePiperSessions(): void {
	sessions.clear()
}

/** 音素序列转模型 id（BOS + 音素/PAD + EOS） */
export function buildPhonemeIds(config: PiperVoiceConfig, phonemes: readonly string[]): number[] {
	const map = config.phoneme_id_map
	const bos = map['^'] ?? [1]
	const eos = map['$'] ?? [2]
	const pad = map['_'] ?? [0]
	const ids = [...bos]
	let mapped = 0
	for (const phoneme of phonemes) {
		const part = map[phoneme]
		if (!part) {
			continue
		}
		mapped += 1
		ids.push(...part, ...pad)
	}
	if (mapped === 0) {
		throw new TtsEngineError('LOCAL_TTS_FAILED', 'Piper 中文音素为空')
	}
	ids.push(...eos)
	return ids
}

/** 加载（并缓存）ONNX 推理会话 */
function loadSession(onnxPath: string): Promise<ort.InferenceSession> {
	const cached = sessions.get(onnxPath)
	if (cached) {
		return cached
	}
	const task = ort.InferenceSession.create(onnxPath, {
		executionProviders: ['cpu'],
	}).catch((error: unknown) => {
		sessions.delete(onnxPath)
		throw error
	})
	sessions.set(onnxPath, task)
	return task
}

/** 执行一次 Piper 推理 */
async function synthesizeWithPiper(
	onnxPath: string,
	config: PiperVoiceConfig,
	ids: readonly number[],
): Promise<Float32Array> {
	const session = await loadSession(onnxPath)
	const feeds: Record<string, ort.Tensor> = {
		input: new ort.Tensor('int64', BigInt64Array.from(ids.map((id) => BigInt(id))), [1, ids.length]),
		input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
		scales: new ort.Tensor(
			'float32',
			Float32Array.from([
				config.inference.noise_scale,
				config.inference.length_scale,
				config.inference.noise_w,
			]),
			[3],
		),
	}
	const outputs = await session.run(feeds)
	const outputName = session.outputNames[0]
	const output = outputName ? outputs[outputName] : undefined
	const data = output?.data
	if (!(data instanceof Float32Array) || data.length === 0) {
		throw new TtsEngineError('LOCAL_TTS_FAILED', 'Piper 未返回有效音频')
	}
	return new Float32Array(data)
}

/**
 * 加载 Piper 中文 pipeline（首次调用会下载音色文件）
 * @param params 模型标识、缓存目录、进度与取消信号
 * @returns 与 transformers TTS pipeline 同形状的可调用函数
 */
export async function loadPiperTtsPipeline(params: {
	id: LocalTtsModelId
	cacheDir: string
	progress: VoiceProgressHandler
	signal: AbortSignal
}): Promise<(text: string, options?: Record<string, unknown>) => Promise<unknown>> {
	if (await isPiperVoiceReady(params.cacheDir)) {
		params.progress({ status: 'downloading', percent: 100 })
	} else {
		await ensurePiperVoiceFiles(params)
	}
	if (params.signal.aborted) {
		throw new Error('download cancelled')
	}
	const paths = piperVoicePaths(params.cacheDir)
	let config: PiperVoiceConfig
	try {
		config = await readPiperVoiceConfig(paths.configPath)
	} catch (error) {
		throw new TtsEngineError(
			'LOCAL_TTS_FAILED',
			`Piper 音色配置读取失败：${toErrorMessage(error)}`,
			error,
		)
	}
	return async (text: string): Promise<unknown> => {
		const normalized = textToPinyin(text)
		if (!normalized) {
			throw new TtsEngineError('LOCAL_TTS_FAILED', 'Piper 待合成文本为空')
		}
		try {
			const phonemes = await phonemizePinyin(normalized)
			const ids = buildPhonemeIds(config, phonemes)
			const audio = await synthesizeWithPiper(paths.onnxPath, config, ids)
			return {
				audio,
				sampling_rate: config.audio.sample_rate,
			}
		} catch (error) {
			if (error instanceof TtsEngineError) {
				throw error
			}
			throw new TtsEngineError(
				'LOCAL_TTS_FAILED',
				`Piper 中文合成失败：${toErrorMessage(error)}`,
				error,
			)
		}
	}
}
