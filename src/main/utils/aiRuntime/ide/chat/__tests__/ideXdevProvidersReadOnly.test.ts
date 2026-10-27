/**
 * agent:// 子代理提供方只读标记透传测试：
 * readOnly 任务经 createSubAgentRecordProvider 的列表与单查路径均透出只读标记，
 * 普通任务不携带该键（零回归）。
 */
import { createSubAgentRecordProvider } from '../ideXdevProvidersCore';
import { createSubAgentRegistry } from '../subAgentCore';

describe('createSubAgentRecordProvider 只读标记透传', () => {
	it('只读任务列表与单查路径均透出 readOnly', () => {
		const registry = createSubAgentRegistry();
		const task = registry.create('thread-ro', '聚焦只读探查');
		task.readOnly = true;
		const provider = createSubAgentRecordProvider(registry, 'thread-ro');
		expect(provider.listTasks()).toEqual([expect.objectContaining({ id: task.id, readOnly: true })]);
		expect(provider.getTask(task.id)?.readOnly).toBe(true);
	});

	it('普通任务不携带 readOnly 键', () => {
		const registry = createSubAgentRegistry();
		const task = registry.create('thread-rw', '普通执行任务');
		const provider = createSubAgentRecordProvider(registry, 'thread-rw');
		const view = provider.getTask(task.id);
		expect(view?.readOnly).toBeUndefined();
		expect(Object.prototype.hasOwnProperty.call(view, 'readOnly')).toBe(false);
	});
});
