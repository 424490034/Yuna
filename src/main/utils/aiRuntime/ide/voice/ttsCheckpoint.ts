/**
 * 本地语音模型检查点：确保所选 TTS 模型权重已安装并可用，并清理遗留缓存。
 *
 * 与下载服务的区别：下载服务负责状态机与 UI 进度，本模块只回答「这份检查点现在能用吗」，
 * 不能时触发一次安装、再次校验，最后返回仓库目录；安装失败直接抛错，不伪造成功。
 * 遗留缓存只清理本仓库不再使用的单下划线 Kokoro 目录与旧 `tts-runtime`，
 * 不触碰 transformers 正在使用的权重目录，避免误删导致现有朗读不可用。
 */

import fs from 'node:fs/promises';
import path from 'node:path';

import {
	LOCAL_TTS_MODELS,
	type LocalTtsModelId,
} from '../../../../../shared/ide/localVoiceModels';
import { TTS_MODELS_DIR } from '../../inference/localModelPaths';

/** 检查点依赖（测试可替换） */
export interface TtsCheckpointOptions {
	/** 语音模型根目录（缺省进程级 TTS 目录） */
	modelsDir?: string;
	/** 就绪判定（缺省读本地模型就绪标记） */
	isReady?: (model: LocalTtsModelId) => Promise<boolean>;
	/** 触发安装（缺省用推理线初始化即下载） */
	install?: (model: LocalTtsModelId) => Promise<void>;
	/** 删除一个遗留目录（缺省递归强制删除） */
	removePath?: (dir: string) => Promise<void>;
	/** 遗留目录解析（缺省 {@link defaultObsoleteTtsCaches}） */
	obsoletePaths?: (modelsDir: string) => string[];
}

/**
 * 返回模型仓库目录
 * @param modelsDir 语音模型根目录
 * @param model 模型标识
 * @returns 仓库权重目录
 */
export function getTtsModelDir(modelsDir: string, model: LocalTtsModelId): string {
	return path.join(modelsDir, ...LOCAL_TTS_MODELS[model].repo.split('/'));
}

/**
 * 默认遗留缓存：单下划线 Kokoro 目录与旧 tts-runtime 边运行时
 * @param modelsDir 语音模型根目录
 * @returns 可安全删除的目录列表
 */
export function defaultObsoleteTtsCaches(modelsDir: string): string[] {
	return [
		path.join(modelsDir, 'onnx-community_Kokoro-82M-v1.0-ONNX'),
		path.join(path.dirname(modelsDir), 'tts-runtime'),
	];
}

/** 默认就绪判定：延迟加载，避免检查点模块拖入推理依赖 */
async function defaultIsReady(model: LocalTtsModelId): Promise<boolean> {
	const module = await import('./localTtsReadiness');
	return module.isLocalTtsModelReady(model);
}

/** 默认安装：用推理线加载即下载，成功后写就绪标记 */
async function defaultInstall(model: LocalTtsModelId, modelsDir: string): Promise<void> {
	const { loadTtsPipeline } = await import('../../inference/localVoicePipeline');
	await loadTtsPipeline({
		id: model,
		cacheDir: modelsDir,
		progress: () => undefined,
		signal: new AbortController().signal,
	});
}

/**
 * 确保模型检查点已安装并校验通过，清理遗留缓存后返回仓库目录
 * @param model 模型标识
 * @param options 可注入依赖
 * @returns 仓库权重目录
 */
export async function ensureTtsCheckpoint(
	model: LocalTtsModelId,
	options: TtsCheckpointOptions = {},
): Promise<string> {
	const modelsDir = options.modelsDir ?? TTS_MODELS_DIR;
	const dir = getTtsModelDir(modelsDir, model);
	const isReady = options.isReady ?? defaultIsReady;
	const install = options.install ?? ((value: LocalTtsModelId) => defaultInstall(value, modelsDir));
	if (!(await isReady(model))) {
		await install(model);
		if (!(await isReady(model))) {
			throw new Error(`本地语音模型 ${model} 检查点未就绪`);
		}
	}
	const removePath =
		options.removePath ?? ((target: string) => fs.rm(target, { recursive: true, force: true }));
	const obsolete = (options.obsoletePaths ?? defaultObsoleteTtsCaches)(modelsDir);
	for (const target of obsolete) {
		try {
			await removePath(target);
		} catch {
			// 遗留缓存清理失败不影响检查点可用性
		}
	}
	return dir;
}
