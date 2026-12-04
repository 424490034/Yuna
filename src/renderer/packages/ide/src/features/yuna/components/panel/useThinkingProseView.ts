/**
 * 已完成思考正文的「仅 prose / 完整」视图状态。
 *
 * 流式阶段始终返回完整正文且不提供切换；完成后默认仅 prose，
 * 并允许用户切换回完整思考内容。
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import { extractProseOnlyThinking } from '../../utils/proseOnlyThinking';

/** 思考阶段 */
type Phase = 'thinking' | 'streaming' | 'done';

/** 切换节流间隔：避免连点导致状态抖动 */
const TOGGLE_THROTTLE_MS = 200;

/** 入参 */
interface Params {
	/** 当前思考阶段 */
	phase: Phase;
	/** 完整思考正文 */
	fullText: string;
}

/** 视图状态 */
interface View {
	/** 实际渲染的思考正文 */
	body: string;
	/** 当前是否仅显示 prose */
	proseOnly: boolean;
	/** 是否显示切换按钮（仅完成态且存在被过滤内容） */
	canToggle: boolean;
	/** 切换仅 prose / 完整思考 */
	toggleProseOnly: () => void;
}

/**
 * 计算思考正文视图状态。
 * @param params 当前阶段与完整正文
 * @returns 渲染正文、视图模式与切换入口
 */
export function useThinkingProseView({ phase, fullText }: Params): View {
	// info 用户选择的仅 prose 偏好，完成态默认开启
	const [proseOnly, setProseOnly] = useState(true);
	// info 上次切换时间戳，用于节流防连点
	const lastToggleAtRef = useRef(0);
	// info 仅 prose 提取结果；与原文一致表示无需切换
	const extracted = useMemo(() => extractProseOnlyThinking(fullText), [fullText]);
	// info 是否处于可切换的完成态
	const isCompleted = phase === 'done';
	// info 提取是否真的剔除了内容（忽略首尾空白差异，避免仅有空行时误配切换）
	const hasFilteredContent = extracted.trim() !== fullText.trim();
	// info 仅在完成态且存在被过滤内容时提供切换
	const canToggle = isCompleted && hasFilteredContent;
	// info 完成态默认仅 prose；流式阶段始终展示完整正文
	const body = isCompleted && hasFilteredContent && proseOnly ? extracted : fullText;
	// info 切换处理：节流窗口内的重复触发直接忽略
	const toggleProseOnly = useCallback(() => {
		const now = Date.now();
		if (now - lastToggleAtRef.current < TOGGLE_THROTTLE_MS) {
			return;
		}
		lastToggleAtRef.current = now;
		setProseOnly((value) => !value);
	}, []);
	return { body, proseOnly, canToggle, toggleProseOnly };
}
