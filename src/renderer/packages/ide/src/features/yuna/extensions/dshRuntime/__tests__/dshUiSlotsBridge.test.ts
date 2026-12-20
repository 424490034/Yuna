/** DSH 客户端 UI 插槽引擎桥：模块图暴露真实 SlotCore。 */
import { getDshUiSlotCore, resetDshUiSlotCoreForTest } from '../dshUiSlotsBridge';

describe('dshUiSlotsBridge', () => {
	afterEach(() => resetDshUiSlotCoreForTest());

	it('提供官方 SlotCore 与预置 root 槽位', () => {
		const first = getDshUiSlotCore();
		const second = getDshUiSlotCore();
		expect(second).toBe(first);
		expect(first.specDynamic('root')).toEqual({ kind: 'single', scope: 'root' });
	});
});
