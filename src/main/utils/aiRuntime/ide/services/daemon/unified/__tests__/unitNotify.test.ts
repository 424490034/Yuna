/**
 * unitNotify 单测 —— 批窗合并、行数上限、突发停止与结算补发。
 */

import {
	NOTIFY_BURST,
	NOTIFY_MAX_LINES,
	type NotifyBatch,
	type NotifyScheduler,
} from '../../../../chat/asyncNotifyCore';
import { UnitNotifyChannel } from '../unitNotify';

/** 手动定时器：用显式 tick 推进批窗，避免依赖真实时钟 */
function createManualScheduler(): {
	scheduler: NotifyScheduler;
	tick(): void;
	pending(): number;
} {
	let queue: Array<() => void> = [];
	return {
		scheduler: {
			schedule(run: () => void): { cancel(): void } {
				queue.push(run);
				return {
					cancel: () => {
						queue = queue.filter((item) => item !== run);
					},
				};
			},
		},
		tick(): void {
			const ready = queue;
			queue = [];
			for (const run of ready) run();
		},
		pending(): number {
			return queue.length;
		},
	};
}

/** 创建受测通道 */
function makeChannel(
	manual: ReturnType<typeof createManualScheduler>,
	pattern = 'ERROR',
): { channel: UnitNotifyChannel; batches: NotifyBatch[] } {
	const batches: NotifyBatch[] = [];
	const channel = new UnitNotifyChannel({
		pattern,
		emit: (batch) => batches.push(batch),
		scheduler: manual.scheduler,
		now: () => 0,
	});
	return { channel, batches };
}

describe('单位通知通道', () => {
	it('同批窗内命中行合并为一个批次，空行与非命中行被忽略', () => {
		const manual = createManualScheduler();
		const { channel, batches } = makeChannel(manual);
		channel.push('ok\nERROR one\n   \nERROR two\n');
		expect(manual.pending()).toBe(1);
		expect(batches).toEqual([]);
		manual.tick();
		expect(batches).toEqual([{ lines: ['ERROR one', 'ERROR two'], omitted: 0, stopped: false }]);
	});

	it('单批最多保留行数上限，超出部分只累计省略数', () => {
		const manual = createManualScheduler();
		const { channel, batches } = makeChannel(manual);
		const lines = Array.from({ length: NOTIFY_MAX_LINES + 7 }, (_, index) => `ERROR ${index}`);
		channel.push(`${lines.join('\n')}\n`);
		manual.tick();
		expect(batches[0].lines).toHaveLength(NOTIFY_MAX_LINES);
		expect(batches[0].omitted).toBe(7);
	});

	it('耗尽突发额度后标记 stopped 并停止后续投递', () => {
		const manual = createManualScheduler();
		const { channel, batches } = makeChannel(manual);
		for (let index = 0; index < NOTIFY_BURST; index += 1) {
			channel.push(`ERROR ${index}\n`);
			manual.tick();
		}
		expect(batches).toHaveLength(NOTIFY_BURST);
		expect(batches[NOTIFY_BURST - 1].stopped).toBe(true);
		channel.push('ERROR late\n');
		expect(manual.pending()).toBe(0);
		expect(batches).toHaveLength(NOTIFY_BURST);
	});

	it('结算补发未满批窗的尾段', () => {
		const manual = createManualScheduler();
		const { channel, batches } = makeChannel(manual);
		channel.push('ERROR tail-no-newline');
		expect(manual.pending()).toBe(0);
		channel.finish();
		expect(batches).toEqual([{ lines: ['ERROR tail-no-newline'], omitted: 0, stopped: false }]);
	});

	it('无命中行时不投递任何批次', () => {
		const manual = createManualScheduler();
		const { channel, batches } = makeChannel(manual);
		channel.push('ok\nfine\n');
		expect(manual.pending()).toBe(0);
		channel.finish();
		expect(batches).toEqual([]);
	});
});
