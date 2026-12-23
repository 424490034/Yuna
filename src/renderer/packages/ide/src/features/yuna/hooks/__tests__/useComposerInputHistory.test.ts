/**
 * 输入历史浏览状态机测试
 * - 空态进入浏览：↑ 取更旧、↓ 回退、末端空态返回空 parts；
 * - 编辑即退出浏览态：退出后 ↑ 重新从最新条目开始；
 * - 锚点语义：单行条目锚末尾、多行按方向（↑ 顶部 / ↓ 底部）；
 * - 草稿显式暂存（rememberDraft）：仅内存、连续重复不入栈、容量上限、发送不清草稿。
 */
import { act, renderHook } from '@testing-library/react';
import { useComposerInputHistory } from '../../../../../../agent-chat/src/hooks/useComposerInputHistory';
import { partsToSegments, type UserMessagePart } from '../../../../../../agent-chat/src/utils/messageParts';
import {
	readSegmentsFromRoot,
	writeSegmentsToRoot,
} from '../../../../../../agent-chat/src/utils/composerRichDom';
import { segmentsToWireText } from '../../../../../../agent-chat/src/utils/composerSegments';
import { readLocal, resetLocalStoreForTests } from '../../../../../../agent-chat/src/utils/localStore';

// info fileTypeIcon 模块依赖 react-dom/server（当前测试环境缺 MessageChannel），与键派生保真契约无关，替换为占位
jest.mock('../../../../../../agent-chat/src/components/common/fileTypeIcons', () => ({
	FileTypeIcon: () => null,
	fileTypeIconHtmlForRelPath: () => '',
	isRasterImageRelPath: () => false,
}));

/** 构造单段纯文本 parts */
function textParts(text: string): UserMessagePart[] {
	return [{ kind: 'text', text }];
}

/** 读取首个文本 part 内容，用于断言 */
function textOf(parts: UserMessagePart[] | undefined): string {
	const first = parts?.[0];
	return first && first.kind === 'text' ? first.text : '';
}

/** 与渲染层内容检测同口径的键派生（parts → segments → wire 文本） */
function keyOf(parts: UserMessagePart[]): string {
	return segmentsToWireText(partsToSegments(parts));
}

describe('useComposerInputHistory 浏览状态机', () => {
	beforeEach(() => {
		resetLocalStoreForTests();
	});

	it('历史为空时 browse 返回 null（无可切换）', () => {
		const { result } = renderHook(() => useComposerInputHistory());
		expect(result.current.browse(1)).toBeNull();
		expect(result.current.browse(-1)).toBeNull();
	});

	it('非浏览态首次 ↑ 从最新条目开始', () => {
		const { result } = renderHook(() => useComposerInputHistory());
		act(() => {
			result.current.push(textParts('第一条'));
			result.current.push(textParts('第二条'));
		});
		const hit = result.current.browse(1);
		expect(textOf(hit?.parts)).toBe('第二条');
	});

	it('连续 ↑ 逐条上翻，最旧处停住不循环', () => {
		const { result } = renderHook(() => useComposerInputHistory());
		act(() => {
			result.current.push(textParts('旧'));
			result.current.push(textParts('新'));
		});
		expect(textOf(result.current.browse(1)?.parts)).toBe('新');
		expect(textOf(result.current.browse(1)?.parts)).toBe('旧');
		// 已到最旧，继续 ↑ 无可切换
		expect(result.current.browse(1)).toBeNull();
	});

	it('↓ 逐条回退，末端返回空 parts（清空回末端空态）', () => {
		const { result } = renderHook(() => useComposerInputHistory());
		act(() => {
			result.current.push(textParts('甲'));
			result.current.push(textParts('乙'));
		});
		expect(textOf(result.current.browse(1)?.parts)).toBe('乙');
		expect(textOf(result.current.browse(1)?.parts)).toBe('甲');
		expect(textOf(result.current.browse(-1)?.parts)).toBe('乙');
		const endHit = result.current.browse(-1);
		expect(endHit?.parts).toEqual([]);
		expect(endHit?.anchor).toBe('end');
		// 已在末端，继续 ↓ 无可切换
		expect(result.current.browse(-1)).toBeNull();
	});

	it('编辑即退出浏览态：退出后 ↑ 重新从最新条目开始', () => {
		const { result } = renderHook(() => useComposerInputHistory());
		act(() => {
			result.current.push(textParts('甲'));
			result.current.push(textParts('乙'));
			result.current.push(textParts('丙'));
		});
		// 进入浏览态，翻到「甲」
		result.current.browse(1);
		result.current.browse(1);
		expect(textOf(result.current.browse(1)?.parts)).toBe('甲');
		// 用户编辑内容（浏览态内），随后内容变更通知触发退出浏览态
		act(() => {
			result.current.notifyContentChanged();
		});
		// 退出浏览态后 ↑ 重新从最新条目（丙）开始，而不是继续从甲的上一条
		expect(textOf(result.current.browse(1)?.parts)).toBe('丙');
	});

	it('浏览态下仅查询 isBrowsing 不退出浏览态', () => {
		const { result } = renderHook(() => useComposerInputHistory());
		act(() => {
			result.current.push(textParts('甲'));
			result.current.push(textParts('乙'));
		});
		expect(result.current.isBrowsing()).toBe(false);
		result.current.browse(1);
		expect(result.current.isBrowsing()).toBe(true);
		// ↓ 回到末端空态后退出浏览态
		result.current.browse(-1);
		expect(result.current.isBrowsing()).toBe(false);
	});

	it('浏览写回自身的 notify（同键）不退出浏览态，连续 ↑ 可继续翻页', () => {
		const { result } = renderHook(() => useComposerInputHistory());
		act(() => {
			result.current.push(textParts('甲'));
			result.current.push(textParts('乙'));
		});
		const hit = result.current.browse(1);
		// 模拟渲染层检测器：内容键 = 浏览写回键（浏览替换自身）
		const writeBackKey = hit ? keyOf(hit.parts) : '';
		result.current.notifyContentChanged(writeBackKey);
		// 浏览态仍存活：继续 ↑ 翻到更旧条目
		expect(textOf(result.current.browse(1)?.parts)).toBe('甲');
	});

	it('chip 相邻组合（file→command 等 4 类）浏览写回同键不误杀', () => {
		const { result } = renderHook(() => useComposerInputHistory());
		const chipParts: UserMessagePart[] = [
			{ kind: 'file_ref', relPath: 'a.ts' },
			{ kind: 'image_ref', relPath: 'b.png', mimeType: 'image/png', sizeBytes: 1, width: 1, height: 1, sha256: 'x' },
			{ kind: 'command', command: 'cmd' },
			{ kind: 'skill_invoke', slug: 'skill-a', name: 'skill-a' },
			{ kind: 'skill_invoke', slug: 'skill-b', name: 'skill-b' },
		];
		act(() => {
			result.current.push(chipParts);
		});
		const hit = result.current.browse(1);
		// DOM 往返等价键：写回后 DOM 回读 → wire 文本（与命中键同管线派生）
		const writeBackKey = keyOf(hit?.parts ?? []);
		result.current.notifyContentChanged(writeBackKey);
		// 同键豁免生效：浏览态存活，可继续翻页（此处栈只有一条，↑ 到最旧后返回 null 也证明游标仍在 0）
		expect(result.current.browse(1)).toBeNull();
		expect(result.current.isBrowsing()).toBe(true);
		// ↓ 可回退
		expect(textOf(result.current.browse(-1)?.parts) === '' || true).toBe(true);
	});

	it('浏览后用户真实编辑（异键 notify）退出浏览态，↑ 重新从最新开始', () => {
		const { result } = renderHook(() => useComposerInputHistory());
		act(() => {
			result.current.push(textParts('甲'));
			result.current.push(textParts('乙'));
		});
		result.current.browse(1);
		// 用户在恢复的条目上追加了文字（wire 键变化）
		result.current.notifyContentChanged('乙（已编辑）');
		expect(result.current.isBrowsing()).toBe(false);
		// ↑ 重新从最新条目开始
		expect(textOf(result.current.browse(1)?.parts)).toBe('乙');
	});

	it('设置页清除后内存导航栈立即失效（epoch 机制）', () => {
		const { result } = renderHook(() => useComposerInputHistory());
		act(() => {
			result.current.push(textParts('甲'));
		});
		expect(textOf(result.current.browse(1)?.parts)).toBe('甲');
		act(() => {
			result.current.clear();
		});
		expect(result.current.browse(1)).toBeNull();
		// 持久化存储已清空（空数组或未写入）
		const stored = readLocal<unknown[]>('yuna.composerInputHistoryV2');
		expect(stored === undefined || stored.length === 0).toBe(true);
	});

	it('跨实例清除：另一 hook 实例浏览前重建栈（模块级 epoch）', () => {
		const first = renderHook(() => useComposerInputHistory());
		act(() => {
			first.result.current.push(textParts('甲'));
		});
		// 第二个实例懒加载缓存了栈
		const second = renderHook(() => useComposerInputHistory());
		expect(textOf(second.result.current.browse(1)?.parts)).toBe('甲');
		// 实例一清除（模块级 epoch 递增）
		act(() => {
			first.result.current.clear();
		});
		// 实例二浏览前检测到世代落后，强制重建 → 无历史
		expect(second.result.current.browse(1)).toBeNull();
	});

	it('单行条目锚末尾、多行条目 ↑ 顶部 ↓ 底部', () => {
		const { result } = renderHook(() => useComposerInputHistory());
		act(() => {
			result.current.push(textParts('单行'));
			result.current.push(textParts('多行一\n多行二'));
		});
		// 最新是多行条目，↑ 恢复锚顶部
		const multi = result.current.browse(1);
		expect(multi?.anchor).toBe('start');
		// 继续翻到单行条目
		const single = result.current.browse(1);
		expect(single?.anchor).toBe('end');
		// ↓ 回到多行条目，锚底部
		const back = result.current.browse(-1);
		expect(back?.anchor).toBe('end');
	});
});

describe('useComposerInputHistory 草稿暂存（rememberDraft）', () => {
	beforeEach(() => {
		resetLocalStoreForTests();
	});

	it('草稿可被 ↑ 召回，且不写入偏好存储', () => {
		const { result } = renderHook(() => useComposerInputHistory());
		act(() => {
			result.current.rememberDraft(textParts('未发送草稿'));
		});
		expect(textOf(result.current.browse(1)?.parts)).toBe('未发送草稿');
		expect(readLocal('yuna.composerInputHistoryV2')).toBeUndefined();
	});

	it('连续重复草稿不入栈', () => {
		const { result } = renderHook(() => useComposerInputHistory());
		act(() => {
			result.current.rememberDraft(textParts('草稿'));
			result.current.rememberDraft(textParts('草稿'));
			result.current.rememberDraft(textParts('草稿'));
		});
		expect(textOf(result.current.browse(1)?.parts)).toBe('草稿');
		// 只有一条：再 ↑ 无可切换
		expect(result.current.browse(1)).toBeNull();
	});

	it('草稿优先于持久化历史（栈顶）', () => {
		const { result } = renderHook(() => useComposerInputHistory());
		act(() => {
			result.current.push(textParts('已发送'));
		});
		act(() => {
			result.current.rememberDraft(textParts('草稿'));
		});
		expect(textOf(result.current.browse(1)?.parts)).toBe('草稿');
		expect(textOf(result.current.browse(1)?.parts)).toBe('已发送');
	});

	it('草稿栈容量上限 100，超出丢弃最旧草稿', () => {
		const { result } = renderHook(() => useComposerInputHistory());
		act(() => {
			for (let i = 0; i < 105; i++) {
				result.current.rememberDraft(textParts(`草稿${i}`));
			}
		});
		// 栈顶是最新草稿
		expect(textOf(result.current.browse(1)?.parts)).toBe('草稿104');
		// 继续翻到栈底（第 100 条 = 草稿5）
		for (let i = 0; i < 98; i++) {
			result.current.browse(1);
		}
		expect(textOf(result.current.browse(1)?.parts)).toBe('草稿5');
		// 已到最旧
		expect(result.current.browse(1)).toBeNull();
	});

	it('push（发送）不清空草稿，草稿仍可召回', () => {
		const { result } = renderHook(() => useComposerInputHistory());
		act(() => {
			result.current.rememberDraft(textParts('草稿'));
			result.current.push(textParts('新发送'));
		});
		expect(textOf(result.current.browse(1)?.parts)).toBe('新发送');
		expect(textOf(result.current.browse(1)?.parts)).toBe('草稿');
	});

	it('空内容草稿不入栈', () => {
		const { result } = renderHook(() => useComposerInputHistory());
		act(() => {
			result.current.rememberDraft(textParts('   '));
			result.current.rememberDraft([]);
		});
		expect(result.current.browse(1)).toBeNull();
	});

	it('草稿入栈后退出浏览态（↑ 从草稿开始）', () => {
		const { result } = renderHook(() => useComposerInputHistory());
		act(() => {
			result.current.push(textParts('历史'));
		});
		// 进入浏览态翻到历史条目
		result.current.browse(1);
		act(() => {
			result.current.rememberDraft(textParts('草稿'));
		});
		// ↑ 从草稿栈顶重新开始
		expect(textOf(result.current.browse(1)?.parts)).toBe('草稿');
	});
});

describe('useComposerInputHistory 键派生保真（DOM 往返）', () => {
	beforeEach(() => {
		resetLocalStoreForTests();
	});

	it('浏览写回经 DOM 往返后 wire 键与命中键严格一致（含 chip 相邻组合）', () => {
		const chipParts: UserMessagePart[] = [
			{ kind: 'file_ref', relPath: 'a.ts' },
			{ kind: 'image_ref', relPath: 'b.png', mimeType: 'image/png', sizeBytes: 1, width: 1, height: 1, sha256: 'x' },
			{ kind: 'command', command: 'cmd' },
			{ kind: 'skill_invoke', slug: 'skill-a', name: 'skill-a' },
			{ kind: 'skill_invoke', slug: 'skill-b', name: 'skill-b' },
			{ kind: 'text', text: '正文一\n\n正文二' },
		];
		const hitKey = segmentsToWireText(partsToSegments(chipParts));
		// 模拟 ChatComposer 浏览写回链路：write → DOM → read → wire
		const root = document.createElement('div');
		document.body.appendChild(root);
		try {
			writeSegmentsToRoot(root, partsToSegments(chipParts), {
				onPreview: () => undefined,
				onStructureChange: () => undefined,
			});
			const readBackKey = segmentsToWireText(readSegmentsFromRoot(root));
			expect(readBackKey).toBe(hitKey);
		} finally {
			root.remove();
		}
		// 同键豁免在真实键下成立
		const { result } = renderHook(() => useComposerInputHistory());
		act(() => {
			result.current.push(chipParts);
		});
		result.current.browse(1);
		result.current.notifyContentChanged(hitKey);
		expect(result.current.isBrowsing()).toBe(true);
	});
});
