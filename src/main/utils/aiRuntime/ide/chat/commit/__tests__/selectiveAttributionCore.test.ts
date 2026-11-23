/**
 * 行级归属核心测试：多代理混合编辑、用户改动保留、冲突需复核。
 */

import {
	attribute,
	buildContent,
	classify,
	fromLines,
	historySteps,
	toLines,
} from '../selectiveAttributionCore';
import { formatTextPatch } from '../selectivePatchCore';

describe('selectiveAttributionCore', () => {
	it('只把目标代理插入/删除的行判定为 own，用户改动判为 other', () => {
		const head = toLines('one\ntwo\nthree\nfour\n');
		const afterAgent = toLines('one\nAGENT\nthree\nfour\n');
		const work = toLines('one\nAGENT\nthree\nUSER\n');
		const steps = [
			{ actor: 'main', before: head, after: afterAgent },
			{ actor: '~tail', before: afterAgent, after: work },
		];
		const attribution = attribute(head, steps, work);
		const { status } = classify(attribution, new Set(['main']));
		const own = attribution.ops.filter((op) => status[op.id] === 'own');
		expect(own.map((op) => `${op.kind}${op.text}`)).toEqual(['-two', '+AGENT']);
		const content = fromLines(buildContent(attribution, new Set(own.map((op) => op.id))));
		expect(content).toBe('one\nAGENT\nthree\nfour\n');
	});

	it('目标代理改写其他代理新增且未提交的行时标记 review 并给出原因', () => {
		const head = toLines('base\n');
		const afterOther = toLines('base\nother\n');
		const afterMain = toLines('base\nmain\n');
		const attribution = attribute(
			head,
			[
				{ actor: 'ta-2', before: head, after: afterOther },
				{ actor: 'main', before: afterOther, after: afterMain },
			],
			afterMain,
		);
		const { status, reasons } = classify(attribution, new Set(['main']));
		const review = attribution.ops.filter((op) => status[op.id] === 'review');
		expect(review.length).toBeGreaterThan(0);
		expect(reasons.get(review[0].id)).toMatchObject({ kind: 'entangled', with: ['ta-2'] });
	});

	it('历史步骤把无记录区段归为用户/未记录，并从 HEAD 之后开始归属', () => {
		const head = toLines('a\nb\nc\n');
		const edits = [
			{ actor: 'main', before: head, after: toLines('a\nB\nc\n') },
		];
		const work = toLines('a\nB\nc\nUSER\n');
		const steps = historySteps(head, edits, work);
		expect(steps.map((step) => step.actor)).toEqual(['main', '~tail']);
		const attribution = attribute(head, steps, work);
		const { status } = classify(attribution, new Set(['main']));
		const userOp = attribution.ops.find((op) => op.text === 'USER');
		expect(userOp).toBeDefined();
		expect(status[userOp!.id]).toBe('other');
	});

	it('partially committed 历史会跳过 HEAD 已包含的编辑', () => {
		const original = toLines('a\nb\n');
		const edit1 = toLines('a\nB\n');
		const edit2 = toLines('a\nB\nC\n');
		const head = edit1;
		const steps = historySteps(
			head,
			[
				{ actor: 'main', before: original, after: edit1 },
				{ actor: 'main', before: edit1, after: edit2 },
			],
			edit2,
		);
		const attribution = attribute(head, steps, edit2);
		expect(attribution.ops).toHaveLength(1);
		expect(attribution.ops[0]).toMatchObject({ kind: '+', text: 'C', by: 'main' });
	});

	it('生成从 HEAD 到选定内容的 unified patch（含模式变更）', () => {
		const patch = formatTextPatch(
			'src/a.txt',
			{ text: 'one\ntwo\n', mode: '100644' },
			{ text: 'one\nTWO\n', mode: '100755' },
		);
		expect(patch).toContain('diff --git a/src/a.txt b/src/a.txt');
		expect(patch).toContain('old mode 100644');
		expect(patch).toContain('new mode 100755');
		expect(patch).toContain('-two');
		expect(patch).toContain('+TWO');
	});

	it('HEAD 独立前移导致重放与净差异错位时整块标记 reordered', () => {
		const head = toLines('a\nb\nc\n');
		// info 首次记录前已有未提交改动，随后 main 再改；HEAD 已独立前移
		const baseline = toLines('x\nB\na\nc\n');
		const work = toLines('b\nc\nB\na\n');
		const attribution = attribute(
			head,
			[
				{ actor: '~pre', before: head, after: baseline },
				{ actor: 'main', before: baseline, after: work },
			],
			work,
			true,
		);
		const { status, reasons } = classify(attribution, new Set(['main']));
		const reordered = attribution.ops.filter(
			(op) => status[op.id] === 'review' && reasons.get(op.id)?.kind === 'reordered',
		);
		expect(reordered.length).toBeGreaterThan(0);
	});

	it('BOM 不产生额外变更行', () => {
		const head = toLines('\uFEFFone\ntwo\n');
		const work = toLines('\uFEFFone\nTWO\n');
		const attribution = attribute(head, [{ actor: 'main', before: head, after: work }], work);
		expect(attribution.ops).toHaveLength(2);
		expect(attribution.ops.every((op) => op.text !== '\uFEFFone')).toBe(true);
	});
});
