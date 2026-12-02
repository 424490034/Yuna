/**
 * 阶段标记纯逻辑单测：阶段键归一与标签映射
 */
import { STAGE_LABELS_ZH } from '../../../../../../../../shared/ide/superagent/constants';

/** 与组件同源的归一函数（组件内不导出，这里按同规则校验映射覆盖） */
const STAGE_KEYS = [
	'person/delivery',
	'person/answer',
	'person/review',
	'person/blocked',
	'person/failed',
	'working/queued',
	'working',
	'idle',
	'ended',
] as const;

describe('阶段标签映射', () => {
	it('全部阶段键都有中文标签且非空', () => {
		for (const key of STAGE_KEYS) {
			expect(STAGE_LABELS_ZH[key].length).toBeGreaterThan(0);
		}
	});

	it('person 子阶段标签互不相同（避免界面歧义）', () => {
		const personLabels = STAGE_KEYS.filter((key) => key.startsWith('person/')).map(
			(key) => STAGE_LABELS_ZH[key],
		);
		expect(new Set(personLabels).size).toBe(personLabels.length);
	});

	it('排队与进行中标签不同', () => {
		expect(STAGE_LABELS_ZH['working/queued']).not.toBe(STAGE_LABELS_ZH.working);
	});
});
