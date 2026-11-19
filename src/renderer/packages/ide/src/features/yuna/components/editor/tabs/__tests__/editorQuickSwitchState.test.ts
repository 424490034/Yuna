import { createQuickSwitchMachine } from '../../tabs/editorQuickSwitchState';

/** 键序聚合器：模拟 Ctrl 按下 → Tab 循环 → Ctrl 释放 */
function runKeys(machine: ReturnType<typeof createQuickSwitchMachine>, keys: string[]): string[] {
	const log: string[] = [];
	for (const k of keys) {
		switch (k) {
			case 'ctrlDown':
				machine.onModifierDown();
				break;
			case 'ctrlUp':
				log.push(...machine.onModifierUp().map((id) => `accept:${id}`));
				break;
			case 'tab':
				log.push(`move:${machine.navigate(1)}`);
				break;
			case 'shiftTab':
				log.push(`move:${machine.navigate(-1)}`);
				break;
			case 'esc':
				machine.cancel();
				break;
			default:
				break;
		}
	}
	return log;
}

/** 三文件 MRU 栈（首=最近使用） */
const mru = ['tab:a', 'tab:b', 'tab:c'];

describe('editorQuickSwitchState', () => {
	it('idle 态 Ctrl 按下进入 holding，选中 MRU 次位（上一个编辑器语义）', () => {
		const m = createQuickSwitchMachine(mru);
		m.onModifierDown();
		expect(m.phase()).toBe('holding');
		expect(m.activeIndex()).toBe(1);
	});

	it('holding 期间 Tab 向下循环（越界回绕）', () => {
		const m = createQuickSwitchMachine(mru);
		m.onModifierDown();
		expect(m.navigate(1)).toBe('tab:c');
		expect(m.navigate(1)).toBe('tab:a');
		expect(m.navigate(-1)).toBe('tab:c');
	});

	it('Ctrl 释放确认当前选中项并回 idle', () => {
		const m = createQuickSwitchMachine(mru);
		m.onModifierDown();
		m.navigate(1);
		const accepted = m.onModifierUp();
		expect(accepted).toEqual(['tab:c']);
		expect(m.phase()).toBe('idle');
	});

	it('Esc 取消回 idle（无确认项）', () => {
		const m = createQuickSwitchMachine(mru);
		m.onModifierDown();
		m.navigate(1);
		m.cancel();
		expect(m.phase()).toBe('idle');
		expect(m.onModifierUp()).toEqual([]);
	});

	it('空 MRU：按下不进入 holding（无编辑器可切）', () => {
		const m = createQuickSwitchMachine([]);
		m.onModifierDown();
		expect(m.phase()).toBe('idle');
		expect(m.onModifierUp()).toEqual([]);
	});

	it('完整键序：Ctrl↓ Tab Tab Ctrl↑ = 确认 MRU 第 3 位', () => {
		const m = createQuickSwitchMachine(mru);
		expect(runKeys(m, ['ctrlDown', 'tab', 'tab', 'ctrlUp'])).toEqual(['move:tab:c', 'move:tab:a', 'accept:tab:a']);
	});

	it('单编辑器：按下即选中唯一项', () => {
		const m = createQuickSwitchMachine(['tab:a']);
		m.onModifierDown();
		expect(m.activeIndex()).toBe(0);
	});

	it('items() 返回当前列表引用', () => {
		const m = createQuickSwitchMachine(mru);
		expect(m.items()).toEqual(mru);
	});
});
