/**
 * Harness 对话视图 UI 态持久化：折叠态 + 滚动锚点（sessionStorage，窗口内存活）
 * 对话内容本身在主进程线程存储（天然不丢），这里只负责界面态恢复
 */

/** 会话内记忆键 */
const CONV_STORAGE_KEY = 'yuna:harness-conv-state-v1';

/** 持久化的界面态 */
export interface HarnessConvPersistedState {
	/** 展开的条目 key（自动化轮次 / 工单卡执行会话） */
	expanded: string[];
	/** 最近滚动位置（像素；0 表示在底部） */
	scrollTop: number;
}

/** 空态（读取失败或缺省时使用） */
const EMPTY_STATE: HarnessConvPersistedState = { expanded: [], scrollTop: 0 };

/** 读取界面态（非法或缺失回落空态） */
export function readConvState(): HarnessConvPersistedState {
	try {
		const raw = sessionStorage.getItem(CONV_STORAGE_KEY);
		if (!raw) {
			return EMPTY_STATE;
		}
		const parsed = JSON.parse(raw) as Partial<HarnessConvPersistedState>;
		return {
			expanded: Array.isArray(parsed.expanded)
				? parsed.expanded.filter((key): key is string => typeof key === 'string')
				: [],
			scrollTop: typeof parsed.scrollTop === 'number' && parsed.scrollTop > 0 ? parsed.scrollTop : 0,
		};
	} catch {
		return EMPTY_STATE;
	}
}

/** 写入界面态（失败静默，不阻断交互） */
export function writeConvState(state: HarnessConvPersistedState): void {
	try {
		sessionStorage.setItem(CONV_STORAGE_KEY, JSON.stringify(state));
	} catch {
		/* ignore */
	}
}
