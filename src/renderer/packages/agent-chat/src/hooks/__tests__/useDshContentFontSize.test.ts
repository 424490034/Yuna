/**
 * 会话内容字号 hook：读取配置、提交校验、保存失败与外部快照回填。
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { useDshContentFontSize } from '../useDshContentFontSize';
import type { DshConfigFormSnapshot } from '../../extensions/dshRuntime/dshConfigFormsBridge';

/** 测试用配置表单最小面 */
interface MockThemeForm {
	/** 当前快照 */
	snapshot: DshConfigFormSnapshot;
	/** 订阅回调集合 */
	listeners: Set<() => void>;
	/** 配置写入桩 */
	set: jest.Mock;
	/** 读取快照 */
	getSnapshot: () => DshConfigFormSnapshot;
	/** 订阅快照 */
	subscribe: (listener: () => void) => () => void;
	/** 更新快照并广播 */
	emit: (fontSize: number) => void;
}

/** 当前测试表单（jest.mock 工厂只允许访问 mock 前缀变量） */
let mockThemeForm: MockThemeForm;
/** 主题配置入口 id 读取桩 */
let mockThemeGet: jest.Mock;

jest.mock('../../extensions/dshRuntime/dshConfigFormsBridge', () => ({
	getDshConfigFormsService: () => ({ get: (...args: unknown[]) => mockThemeGet(...args) }),
}));

/** 构造可写快照 */
function makeSnapshot(fontSize: number, status: DshConfigFormSnapshot['status'] = 'ready'): DshConfigFormSnapshot {
	return {
		status,
		value: { fontSize },
		base: { fontSize },
		user: { fontSize },
		revision: 1,
		writable: true,
		mode: 'host',
	};
}

/** 构造测试表单 */
function makeThemeForm(): MockThemeForm {
	const form: MockThemeForm = {
		snapshot: makeSnapshot(14),
		listeners: new Set(),
		set: jest.fn(),
		getSnapshot: () => form.snapshot,
		subscribe: (listener) => {
			form.listeners.add(listener);
			return () => form.listeners.delete(listener);
		},
		emit: (fontSize) => {
			form.snapshot = makeSnapshot(fontSize);
			form.listeners.forEach((listener) => listener());
		},
	};
	form.set.mockImplementation(async (_field: string, fontSize: number) => {
		form.emit(fontSize);
		return true;
	});
	return form;
}

/** 测试用 shell 最小面 */
const shell = { invoke: jest.fn() };

describe('useDshContentFontSize', () => {
	beforeEach(() => {
		mockThemeForm = makeThemeForm();
		mockThemeGet = jest.fn(() => mockThemeForm);
	});

	it('读取已保存字号，提交合法值并跟随快照回填', async () => {
		const { result } = renderHook(() => useDshContentFontSize(shell));
		await waitFor(() => expect(result.current.ready).toBe(true));
		expect(result.current.draft).toBe('14');
		expect(mockThemeGet).toHaveBeenCalledWith('ui-theme');

		act(() => result.current.onChangeDraft('16'));
		act(() => result.current.commit());
		await waitFor(() => expect(mockThemeForm.set).toHaveBeenCalledWith('fontSize', 16));
		await waitFor(() => expect(result.current.value).toBe(16));
		expect(result.current.draft).toBe('16');
	});

	it('越界输入不提交并回落已保存值', async () => {
		const { result } = renderHook(() => useDshContentFontSize(shell));
		await waitFor(() => expect(result.current.ready).toBe(true));

		act(() => result.current.onChangeDraft('99'));
		act(() => result.current.commit());
		expect(mockThemeForm.set).not.toHaveBeenCalled();
		expect(result.current.draft).toBe('14');
	});

	it('写入被拒绝时保留草稿并提示失败', async () => {
		mockThemeForm.set.mockResolvedValueOnce(false);
		const { result } = renderHook(() => useDshContentFontSize(shell));
		await waitFor(() => expect(result.current.ready).toBe(true));

		act(() => result.current.onChangeDraft('15'));
		act(() => result.current.commit());
		await waitFor(() => expect(result.current.failed).toBe(true));
		expect(result.current.draft).toBe('15');
		expect(result.current.saving).toBe(false);
	});
});
