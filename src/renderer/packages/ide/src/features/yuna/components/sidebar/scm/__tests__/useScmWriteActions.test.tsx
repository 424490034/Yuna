/**
 * useScmWriteActions 测试：仓库操作继续/中止与未跟踪文件回收站丢弃的 RPC 路由。
 */

import { act, renderHook } from '@testing-library/react';
import { createTranslate } from '../../../../../../../../agent-chat/src/i18n';
import { useScmWriteActions } from '../../../../../../../../agent-chat/src/hooks/useScmWriteActions';

const t = createTranslate('zh-CN');

/** 构造最小 shell 桩 */
function makeShell() {
	const invoke = jest.fn(async () => ({ ok: true }));
	return { invoke } as unknown as NonNullable<Window['yunaShell']>;
}

/** 渲染写操作 hook */
function renderActions(shell: NonNullable<Window['yunaShell']>, rootKey?: string) {
	const refreshGit = jest.fn(async () => undefined);
	const hook = renderHook(() => useScmWriteActions({ shell, t, rootKey, refreshGit }));
	return { hook, refreshGit };
}

describe('useScmWriteActions 仓库操作', () => {
	it('继续操作调用 git:continueOperation 并刷新状态', async () => {
		const shell = makeShell();
		const { hook, refreshGit } = renderActions(shell);

		await act(async () => {
			await hook.result.current.continueOperation();
		});

		expect(shell.invoke).toHaveBeenCalledWith('git:continueOperation', 'main');
		expect(refreshGit).toHaveBeenCalledWith({ force: true });
	});

	it('未跟踪文件丢弃调用 git:discardUntracked 并携带路径', async () => {
		const shell = makeShell();
		const { hook, refreshGit } = renderActions(shell);

		await act(async () => {
			await hook.result.current.discardUntracked(['a.ts', 'b.ts'], undefined, true);
		});

		expect(shell.invoke).toHaveBeenCalledWith('git:discardUntracked', { rels: ['a.ts', 'b.ts'] }, 'main');
		expect(refreshGit).toHaveBeenCalledWith({ force: true });
	});

	it('添加到 .gitignore 调用 git:addToGitignore 并携带路径与刷新', async () => {
		const shell = makeShell();
		const { hook, refreshGit } = renderActions(shell, 'ref/demo');

		await act(async () => {
			await hook.result.current.addToGitignore(['a.ts', 'b.log']);
		});

		expect(shell.invoke).toHaveBeenCalledWith('git:addToGitignore', { rels: ['a.ts', 'b.log'] }, 'ref/demo');
		expect(refreshGit).toHaveBeenCalledWith({ force: true });
	});

	it('中止操作先挂起确认，确认后调用 git:abortOperation', async () => {
		const shell = makeShell();
		const { hook } = renderActions(shell);

		act(() => {
			hook.result.current.abortOperation({ title: '中止合并', body: '中止合并' });
		});
		expect(hook.result.current.pendingDanger).not.toBeNull();

		await act(async () => {
			await hook.result.current.confirmDanger();
		});

		expect(shell.invoke).toHaveBeenCalledWith('git:abortOperation', 'main');
		expect(hook.result.current.pendingDanger).toBeNull();
	});

	it('写操作成功后广播仓库变更事件并携带根标识', async () => {
		const shell = makeShell();
		const { hook } = renderActions(shell, 'ref/demo');
		const listener = jest.fn();
		window.addEventListener('yuna:scm-repository-changed', listener);

		await act(async () => {
			await hook.result.current.continueOperation();
		});

		window.removeEventListener('yuna:scm-repository-changed', listener);
		expect(listener).toHaveBeenCalledTimes(1);
		const event = listener.mock.calls[0][0] as CustomEvent<{ rootKey: string }>;
		expect(event.detail).toEqual({ rootKey: 'ref/demo' });
	});

	it('储藏携带可选消息，缺省时传空串', async () => {
		const shell = makeShell();
		const { hook } = renderActions(shell);

		await act(async () => {
			await hook.result.current.stash('wip 暂存');
		});
		await act(async () => {
			await hook.result.current.stash();
		});

		expect(shell.invoke).toHaveBeenNthCalledWith(1, 'git:stash', 'wip 暂存', 'main');
		expect(shell.invoke).toHaveBeenNthCalledWith(2, 'git:stash', '', 'main');
	});

	it('合并与变基按引用参数调用对应 RPC', async () => {
		const shell = makeShell();
		const { hook } = renderActions(shell, 'ref/demo');

		await act(async () => {
			await hook.result.current.mergeBranch('dev');
		});
		await act(async () => {
			await hook.result.current.rebaseBranch('main');
		});

		expect(shell.invoke).toHaveBeenCalledWith('git:merge', { ref: 'dev' }, 'ref/demo');
		expect(shell.invoke).toHaveBeenCalledWith('git:rebase', { ref: 'main' }, 'ref/demo');
	});
});
