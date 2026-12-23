/**
 * EditorLeftSidebarProblemsPane 分组折叠测试 — 问题按文件分组、组头可折叠展开、点击行跳转。
 * 断言契约：同文件问题聚合同组（组头一次）、折叠后问题行隐藏、展开恢复、行点击回调携带归属。
 */

import { fireEvent, render, screen } from '@testing-library/react';
import { EditorLeftSidebarProblemsPane } from '../../../../../../../agent-chat/src/components/sidebar/EditorLeftSidebarProblemsPane';
import type { WorkspaceProblem } from '../../../../../../../agent-chat/src/hooks/useWorkspaceProblems';
import type { ProblemCounts } from '../../../../../../../agent-chat/src/utils/problemsCore';

/** i18n 桩：直接回退 key（测试只断言结构与交互，不断言文案） */
const t = ((key: string) => key) as never as (key: string) => string;

/** 问题项桩（字段形状与 WorkspaceProblem 一致） */
function makeProblem(rel: string, severity: WorkspaceProblem['severity'], message: string): WorkspaceProblem {
	return {
		resource: `file:///ws/${rel}`,
		rel,
		rootKey: 'main',
		line: 3,
		column: 7,
		severity,
		message,
		source: 'ts',
	};
}

/** 计数桩 */
const counts: ProblemCounts = { error: 2, warning: 1, info: 0, total: 3 };

describe('EditorLeftSidebarProblemsPane 按文件分组折叠', () => {
	it('同文件问题聚合同组：组头仅一次，问题行位于组内', () => {
		const problems = [
			makeProblem('src/a.ts', 'error', 'first error'),
			makeProblem('src/a.ts', 'warning', 'a warning'),
			makeProblem('src/b.ts', 'error', 'second error'),
		];
		render(
			<EditorLeftSidebarProblemsPane problems={problems} counts={counts} t={t} onOpen={jest.fn()} />,
		);
		// 文件名分组头各一次
		expect(screen.getAllByText('a.ts')).toHaveLength(1);
		expect(screen.getAllByText('b.ts')).toHaveLength(1);
		// 全部问题行默认展开可见
		expect(screen.getByText('first error')).toBeTruthy();
		expect(screen.getByText('a warning')).toBeTruthy();
		expect(screen.getByText('second error')).toBeTruthy();
	});

	it('点击组头折叠：该组问题行隐藏，其他组不受影响；再点恢复', () => {
		const problems = [
			makeProblem('src/a.ts', 'error', 'first error'),
			makeProblem('src/b.ts', 'error', 'second error'),
		];
		const { container } = render(
			<EditorLeftSidebarProblemsPane problems={problems} counts={counts} t={t} onOpen={jest.fn()} />,
		);
		// 经组头类名定位（组头与问题行同为 button，title 查询会歧义）
		const headA = container.querySelector<HTMLElement>('.ref-problems-file-head');
		expect(headA?.getAttribute('title')).toBe('src/a.ts');
		fireEvent.click(headA!);
		// a.ts 组已折叠，b.ts 组保持展开
		expect(screen.queryByText('first error')).toBeNull();
		expect(screen.getByText('second error')).toBeTruthy();
		// aria-expanded 同步折叠态
		expect(headA!.getAttribute('aria-expanded')).toBe('false');
		// 再点展开恢复
		fireEvent.click(headA!);
		expect(screen.getByText('first error')).toBeTruthy();
		expect(headA!.getAttribute('aria-expanded')).toBe('true');
		expect(container.querySelector('.ref-problems-group')).not.toBeNull();
	});

	it('点击问题行：回调携带 rel/rootKey/line', () => {
		const onOpen = jest.fn();
		const problems = [makeProblem('src/a.ts', 'error', 'first error')];
		render(
			<EditorLeftSidebarProblemsPane problems={problems} counts={counts} t={t} onOpen={onOpen} />,
		);
		fireEvent.click(screen.getByText('first error'));
		expect(onOpen).toHaveBeenCalledWith('src/a.ts', 'main', 3);
	});

	it('空列表：仅渲染空态文案', () => {
		render(<EditorLeftSidebarProblemsPane problems={[]} counts={counts} t={t} onOpen={jest.fn()} />);
		expect(screen.getByText('app.problemsEmpty')).toBeTruthy();
		expect(screen.queryByText('src/a.ts')).toBeNull();
	});
});
