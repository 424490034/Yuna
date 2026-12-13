// info 发送模型 id 速度后缀拼接（G2-04 模型下拉速度选择器 → chat:send serviceTier）：
// info 主进程 resolveIdeModelSpeedSelector 按尾部 `:<speed>` 后缀拆分并解析服务等级，
// info 渲染层仅负责在发送点把 per-model 速度表拼接到基础条目 id 上。
import { MODEL_SPEED_IDS, type ModelSpeedId } from '../../../../../../../shared/ai/modelSpeedCapability';

/** 速度表收窄后的合法速度集合（含 std） */
const VALID_SPEEDS: readonly string[] = MODEL_SPEED_IDS;

/** 识别模型选择器尾部 `:<speed>` 后缀（非法尾段返回 undefined） */
export function peekModelSpeedSuffix(modelId: string): ModelSpeedId | undefined {
	const index = modelId.lastIndexOf(':');
	if (index <= 0) {
		return undefined;
	}
	const tail = modelId.slice(index + 1);
	return VALID_SPEEDS.includes(tail) ? (tail as ModelSpeedId) : undefined;
}

/**
 * 发送模型 id 解析：per-message 速度后缀（@ 提及 chip 派生）优先不覆盖；
 * per-model 速度表命中基础条目 id 时追加 `:<speed>`；其余原样透传。
 */
export function resolveSendModelIdWithSpeed(
	modelId: string,
	speedByModelId: Record<string, ModelSpeedId> | undefined,
): string {
	const trimmed = modelId.trim();
	if (!trimmed || peekModelSpeedSuffix(trimmed)) {
		return modelId;
	}
	const speed = speedByModelId?.[trimmed];
	if (!speed || !VALID_SPEEDS.includes(speed)) {
		return modelId;
	}
	return `${trimmed}:${speed}`;
}
