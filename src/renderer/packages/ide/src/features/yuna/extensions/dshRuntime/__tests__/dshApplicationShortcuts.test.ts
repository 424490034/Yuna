/** 应用级快捷键注册：所有动作共享服务监听器并读取最新动作面。 */
import { registerDshApplicationShortcuts, type DshApplicationShortcutActions } from '../dshApplicationShortcuts';
import { createDshShortcutsService } from '../dshShortcutsService';

function makeActions(): DshApplicationShortcutActions & { calls: string[] } {
	const calls: string[] = [];
	const push = (name: string) => () => { calls.push(name); };
	return {
		calls,
		canOpenQuickOpen: () => true,
		openQuickOpen: (prefix) => { calls.push(`quick:${prefix}`); },
		toggleSidebar: push('sidebar'),
		canToggleTerminal: () => true,
		toggleTerminal: push('terminal'),
		canToggleDiff: () => true,
		toggleDiff: push('diff'),
		canOpenSearch: () => true,
		openSearch: push('search'),
		saveActiveFile: push('save'),
		newThread: push('new'),
		previousThread: push('previous'),
		nextThread: push('next'),
		threadBack: push('back'),
		threadForward: push('forward'),
		zoomIn: push('zoom-in'),
		zoomOut: push('zoom-out'),
		zoomReset: push('zoom-reset'),
	};
}

describe('dshApplicationShortcuts', () => {
	it('注册后通过单一服务派发应用级快捷键', () => {
		const service = createDshShortcutsService({ runtime: 'desktop', platform: 'windows' });
		const actions = makeActions();
		const dispose = registerDshApplicationShortcuts(actions, service);
		const event = new KeyboardEvent('keydown', {
			code: 'KeyB', ctrlKey: true, bubbles: true, cancelable: true,
		});
		window.dispatchEvent(event);
		expect(actions.calls).toEqual(['sidebar']);
		expect(event.defaultPrevented).toBe(true);
		dispose();
		service.dispose();
	});
});
