/**
 * shell integration 能力单测：shellEnv/promptType/bufferMark/cwd 四件能力（上游 1:1 语义）。
 */
import { Terminal as HeadlessTerminal } from '@xterm/headless';
import type { Terminal as XTermTerminal } from '@xterm/xterm';
import { BufferMarkCapability } from '../bufferMarkCapability';
import { CwdDetectionCapability } from '../cwdDetectionCapability';
import { PromptTypeDetectionCapability } from '../promptTypeDetectionCapability';
import { ShellEnvDetectionCapability } from '../shellEnvDetectionCapability';

/** headless 终端（bufferMark 用；headless 与 xterm 类型差异做双断言转换） */
function makeTerminal(): XTermTerminal {
	return new HeadlessTerminal({ cols: 40, rows: 10, allowProposedApi: true }) as unknown as XTermTerminal;
}

describe('ShellEnvDetectionCapability（上游 1:1）', () => {
	it('setEnvironment：整包更新并发事件；相同值跳过', () => {
		const cap = new ShellEnvDetectionCapability();
		const events: unknown[] = [];
		cap.onDidChangeEnv((e) => events.push(e));
		cap.setEnvironment({ A: '1', B: '2' }, true);
		expect(cap.env.value).toEqual({ A: '1', B: '2' });
		expect(cap.env.isTrusted).toBe(true);
		expect(events).toHaveLength(1);
		// info 相同值跳过
		cap.setEnvironment({ A: '1', B: '2' }, true);
		expect(events).toHaveLength(1);
		// info undefined 值跳过
		cap.setEnvironment({ A: '1', B: undefined }, true);
		expect(cap.env.value).toEqual({ A: '1' });
		cap.dispose();
	});

	it('单项事务：start(clear=0) 继承现值，entry/delete 修改，end 才生效', () => {
		const cap = new ShellEnvDetectionCapability();
		cap.setEnvironment({ A: '1' }, true);
		cap.startEnvironmentSingleVar(false, true);
		cap.setEnvironmentSingleVar('B', '2', true);
		// info end 前不生效
		expect(cap.env.value).toEqual({ A: '1' });
		cap.endEnvironmentSingleVar(true);
		expect(cap.env.value).toEqual({ A: '1', B: '2' });
		// info delete
		cap.startEnvironmentSingleVar(false, true);
		cap.deleteEnvironmentSingleVar('B', '2', true);
		cap.endEnvironmentSingleVar(true);
		expect(cap.env.value).toEqual({ A: '1' });
		// info clear=1：从空表重建
		cap.startEnvironmentSingleVar(true, true);
		cap.setEnvironmentSingleVar('C', '3', true);
		cap.endEnvironmentSingleVar(true);
		expect(cap.env.value).toEqual({ C: '3' });
		// info 不可信叠加：任一环不可信则整体不可信
		cap.setEnvironment({ A: '1' }, true);
		cap.startEnvironmentSingleVar(false, true);
		cap.setEnvironmentSingleVar('B', '2', false);
		cap.endEnvironmentSingleVar(true);
		expect(cap.env.isTrusted).toBe(false);
		cap.dispose();
	});

	it('无 start 直接 entry/end 均为 no-op', () => {
		const cap = new ShellEnvDetectionCapability();
		cap.setEnvironmentSingleVar('A', '1', true);
		cap.endEnvironmentSingleVar(true);
		expect(cap.env.value).toEqual({});
		cap.dispose();
	});
});

describe('PromptTypeDetectionCapability（上游 1:1）', () => {
	it('setPromptType 记录并发事件', () => {
		const cap = new PromptTypeDetectionCapability();
		const events: string[] = [];
		cap.onPromptTypeChanged((v) => {
			if (v) {
				events.push(v);
			}
		});
		cap.setPromptType('starship');
		expect(cap.promptType).toBe('starship');
		expect(events).toEqual(['starship']);
		cap.setPromptType('oh-my-posh');
		expect(cap.promptType).toBe('oh-my-posh');
		cap.dispose();
	});
});

describe('BufferMarkCapability（上游 1:1）', () => {
	it('命名标记：注册可取回，销毁自动移除', () => {
		const term = makeTerminal();
		const cap = new BufferMarkCapability(term);
		cap.addMark({ id: 'cmd-1' });
		const marker = cap.getMark('cmd-1');
		expect(marker).toBeDefined();
		expect(cap.markers().next().value).toBe(marker);
		// info 标记销毁时自动移除（marker.onDispose 钩子）
		marker?.dispose();
		expect(cap.getMark('cmd-1')).toBeUndefined();
		term.dispose();
	});

	it('匿名标记走 marker.id 表，addMark 事件负载完整', () => {
		const term = makeTerminal();
		const cap = new BufferMarkCapability(term);
		const events: { id?: string; hidden?: boolean }[] = [];
		cap.onMarkAdded((e) => events.push({ id: e.id, hidden: e.hidden }));
		cap.addMark({ hidden: true, hoverMessage: 'hint' });
		expect(events).toEqual([{ id: undefined, hidden: true }]);
		cap.dispose();
		term.dispose();
	});
});

describe('CwdDetectionCapability（上游 1:1）', () => {
	it('updateCwd：频次累计 + 最近访问排序 + 变化才发事件', () => {
		const cap = new CwdDetectionCapability();
		const events: string[] = [];
		cap.onDidChangeCwd((cwd) => events.push(cwd));
		cap.updateCwd('/a', true);
		cap.updateCwd('/b', true);
		cap.updateCwd('/a', true);
		expect(cap.cwds).toEqual(['/b', '/a']);
		expect(cap.getCwd()).toBe('/a');
		// info 三次更新值均变化，各发一次事件
		expect(events).toEqual(['/a', '/b', '/a']);
		// info 值与可信度均未变化时不发事件
		cap.updateCwd('/a', true);
		expect(events).toEqual(['/a', '/b', '/a']);
		// info 可信度变化也发事件
		cap.updateCwd('/a', false);
		expect(events).toEqual(['/a', '/b', '/a', '/a']);
		expect(cap.isTrusted).toBe(false);
		cap.dispose();
	});
});
