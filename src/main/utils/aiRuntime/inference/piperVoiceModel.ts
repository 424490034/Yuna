/**
 * Piper 中文音色文件管理
 *
 * 口径：
 * - 仅维护当前内置中文音色 zh_CN-huayan-medium 的 ONNX 与配置下载；
 * - 文件落在本地模型目录的 piper/ 下，与现有 TTS 就绪标记共用；
 * - 下载统一走 downloadToFile（后续接入下载中心）。
 */

import fs from 'node:fs'
import path from 'node:path'

import { modelFileUrls } from './modelSource'
import { downloadToFile } from './resilientDownload'
import {
	createDownloadGroup,
	getDownloadGroup,
} from '../downloadCenter/downloadGroup'
import type { VoiceProgressHandler } from './localVoicePipeline'

/** 音色声明的仓库标识（就绪标记与目录名共用） */
export const PIPER_MODEL_REPO = 'piper'

/** piper-voices 仓库中的音色目录 */
const PIPER_REMOTE_DIR = 'zh/zh_CN/huayan/medium'

/** ONNX 权重最小字节数（防止把 LFS 指针当成权重） */
const PIPER_ONNX_MIN_BYTES = 60_000_000

/** 配置文件最小字节数 */
const PIPER_CONFIG_MIN_BYTES = 1_000

/** 音色文件声明 */
interface PiperVoiceFile {
	/** 仓库内远程文件名 */
	remote: string
	/** 本地文件名 */
	local: string
	/** 最小合法字节数 */
	minBytes: number
	/** 进度占比上限（按累计百分比计算） */
	weight: number
}

/** 当前内置音色文件清单 */
const PIPER_FILES: readonly PiperVoiceFile[] = [
	{
		remote: 'zh_CN-huayan-medium.onnx',
		local: 'zh_CN-huayan-medium.onnx',
		minBytes: PIPER_ONNX_MIN_BYTES,
		weight: 96,
	},
	{
		remote: 'zh_CN-huayan-medium.onnx.json',
		local: 'zh_CN-huayan-medium.onnx.json',
		minBytes: PIPER_CONFIG_MIN_BYTES,
		weight: 4,
	},
]

/** Piper 音色本地路径 */
export interface PiperVoicePaths {
	/** 音色目录 */
	dir: string
	/** ONNX 权重路径 */
	onnxPath: string
	/** 配置路径 */
	configPath: string
}

/** Piper ONNX 配置（仅声明使用到的字段） */
export interface PiperVoiceConfig {
	/** 音频参数 */
	audio: {
		/** 采样率 */
		sample_rate: number
	}
	/** 推理参数 */
	inference: {
		/** 噪声尺度 */
		noise_scale: number
		/** 语速尺度（越大越慢） */
		length_scale: number
		/** 噪声宽度 */
		noise_w: number
	}
	/** 音素到 id 映射 */
	phoneme_id_map: Record<string, number[]>
}

/** 解析音色本地路径 */
export function piperVoicePaths(cacheDir: string): PiperVoicePaths {
	const dir = path.join(cacheDir, PIPER_MODEL_REPO)
	return {
		dir,
		onnxPath: path.join(dir, 'zh_CN-huayan-medium.onnx'),
		configPath: path.join(dir, 'zh_CN-huayan-medium.onnx.json'),
	}
}

/** 判断文件是否达到最小字节数 */
async function isFileReady(file: string, minBytes: number): Promise<boolean> {
	try {
		const stat = await fs.promises.stat(file)
		return stat.isFile() && stat.size >= minBytes
	} catch {
		return false
	}
}

/** 判断音色文件是否全部就绪 */
export async function isPiperVoiceReady(cacheDir: string): Promise<boolean> {
	const paths = piperVoicePaths(cacheDir)
	for (const file of PIPER_FILES) {
		const target = path.join(paths.dir, file.local)
		// eslint-disable-next-line no-await-in-loop
		if (!(await isFileReady(target, file.minBytes))) {
			return false
		}
	}
	return true
}

/** 生成远程候选 URL（自定义镜像 > HF/ModelScope > GitHub） */
export function piperVoiceFileUrls(remoteFile: string): string[] {
	const remotePath = `${PIPER_REMOTE_DIR}/${remoteFile}`
	const urls = [
		...modelFileUrls('rhasspy/piper-voices', remotePath),
		`https://huggingface.co/rhasspy/piper-voices/resolve/main/${remotePath}`,
		`https://raw.githubusercontent.com/rhasspy/piper-voices/main/${remotePath}`,
	]
	return [...new Set(urls)]
}

/**
 * 确保音色文件存在（缺失时走统一下载器）
 * @param params 缓存目录、进度回调与取消信号
 * @returns 音色本地路径
 */
export async function ensurePiperVoiceFiles(params: {
	cacheDir: string
	progress: VoiceProgressHandler
	signal: AbortSignal
}): Promise<PiperVoicePaths> {
	const paths = piperVoicePaths(params.cacheDir)
	await fs.promises.mkdir(paths.dir, { recursive: true })
	// 外层已有批次时沿用，独立下载音色时创建 TTS 批次
	const group =
		getDownloadGroup() ??
		createDownloadGroup({
			kind: 'local-model',
			source: 'ide.local-model.tts',
			title: '本地 TTS 音色下载',
		})
	let doneWeight = 0
	for (const file of PIPER_FILES) {
		const target = path.join(paths.dir, file.local)
		// eslint-disable-next-line no-await-in-loop
		if (await isFileReady(target, file.minBytes)) {
			doneWeight += file.weight
			continue
		}
		const baseWeight = doneWeight
		// eslint-disable-next-line no-await-in-loop
		await downloadToFile({
			urls: piperVoiceFileUrls(file.remote),
			dest: target,
			signal: params.signal,
			minBytes: file.minBytes,
			source: 'ide.local-model.tts',
			group,
			requireDownloadCenter: true,
			onProgress: ({ loaded, total, percent, bytesPerSecond, etaSeconds }) => {
				const scaled = baseWeight + (file.weight * percent) / 100
				params.progress({
					status: 'downloading',
					percent: Math.max(0, Math.min(100, Math.round(scaled))),
					loaded,
					total,
					bytesPerSecond,
					etaSeconds,
					file: file.remote,
				})
			},
		})
		doneWeight += file.weight
	}
	params.progress({ status: 'downloading', percent: 100 })
	return paths
}

/** 读取 Piper ONNX 配置 */
export async function readPiperVoiceConfig(configPath: string): Promise<PiperVoiceConfig> {
	const raw = await fs.promises.readFile(configPath, 'utf8')
	const parsed = JSON.parse(raw) as Partial<PiperVoiceConfig>
	if (
		!parsed.audio ||
		typeof parsed.audio.sample_rate !== 'number' ||
		!parsed.inference ||
		typeof parsed.inference.noise_scale !== 'number' ||
		typeof parsed.inference.length_scale !== 'number' ||
		typeof parsed.inference.noise_w !== 'number' ||
		!parsed.phoneme_id_map
	) {
		throw new Error('Piper 音色配置不完整')
	}
	return {
		audio: { sample_rate: parsed.audio.sample_rate },
		inference: {
			noise_scale: parsed.inference.noise_scale,
			length_scale: parsed.inference.length_scale,
			noise_w: parsed.inference.noise_w,
		},
		phoneme_id_map: parsed.phoneme_id_map,
	}
}
