/**
 * OperatingFloor 知识库受控选择测试：
 * 菜单开合与刷新不丢失已选 id，对外暴露受控对象供面板浮层与发送链路复用。
 */
import { act, renderHook } from '@testing-library/react';
import { useOperatingFloorKnowledgeBases } from '../hooks/useOperatingFloorKnowledgeBases';

// info 面板入口在 jsdom 下含 worker/env 动态导入：仅取真实知识库 Hook 实现
jest.mock('../../../../../../packages/ide/src/features/yuna/panelEntry', () => {
	const actual = jest.requireActual(
		'../../../../../../packages/ide/src/features/yuna/hooks/useComposerKnowledgeBases',
	) as { useComposerKnowledgeBases: unknown };
	return { useComposerKnowledgeBases: actual.useComposerKnowledgeBases };
});

jest.mock('../../../../../../packages/ide/src/features/yuna/apis/knowledgeBase', () => ({
	useKnowledgeBaseList: jest.fn(),
}));

// info 知识库列表桩（通过 jest.requireMock 读取，避免宿主源码深链）
const knowledgeBaseApi = jest.requireMock('../../../../../../packages/ide/src/features/yuna/apis/knowledgeBase') as {
	useKnowledgeBaseList: jest.Mock;
};

// info 知识库列表响应
const LIST_RESULT = {
	total: 3,
	list: [
		{ id: 12, name: '产品库', description: '产品文档' },
		{ id: 8, name: '接口库', description: null },
		{ id: 21, name: '运维库' },
	],
};

let fetchList: jest.Mock<Promise<void>, []>;

beforeEach(() => {
	fetchList = jest.fn(async () => undefined);
	knowledgeBaseApi.useKnowledgeBaseList.mockReturnValue([
		{ data: LIST_RESULT, loading: false, error: null },
		fetchList,
	] as never);
});

describe('useOperatingFloorKnowledgeBases', () => {
	it('暴露排序后的知识库列表与选择操作', async () => {
		const { result } = renderHook(() => useOperatingFloorKnowledgeBases(false));
		await act(async () => undefined);

		// info 列表按名称排序（中文按拼音），描述缺失回落 undefined
		expect(result.current.bases.map((base) => base.id)).toEqual([12, 8, 21]);
		expect(result.current.bases[0]).toEqual({
			id: 12,
			name: '产品库',
			description: '产品文档',
		});

		act(() => result.current.toggle(12));
		act(() => result.current.add(8));
		act(() => result.current.add(8));
		expect(result.current.selectedIds).toEqual([12, 8]);
		expect(result.current.selectedNames).toEqual(['产品库', '接口库']);

		act(() => result.current.remove(12));
		expect(result.current.selectedIds).toEqual([8]);
	});

	it('菜单再次展开（发送后下一轮）仍保持已选 id 并刷新列表', async () => {
		const { result, rerender } = renderHook(
			({ open }: { open: boolean }) => useOperatingFloorKnowledgeBases(open),
			{ initialProps: { open: false } },
		);
		await act(async () => undefined);

		act(() => result.current.toggle(21));
		expect(result.current.selectedIds).toEqual([21]);
		expect(fetchList).not.toHaveBeenCalled();

		// info 关闭再展开模拟下一轮打开菜单：刷新列表但选择不丢
		rerender({ open: true });
		await act(async () => undefined);
		expect(fetchList).toHaveBeenCalledTimes(1);
		expect(result.current.selectedIds).toEqual([21]);

		rerender({ open: false });
		act(() => result.current.toggle(12));
		rerender({ open: true });
		await act(async () => undefined);
		expect(result.current.selectedIds).toEqual([21, 12]);
	});
});
