/** DSH 客户端共享槽位模块导出面用例：插件 require('@deepseek-ai/dsh-client-ui-slots') 的官方成员。 */
import {
	SlotCore,
	SlotOwnershipError,
	StaleAuthorizationError,
	apply,
	resolveSlotLabel,
	standardHookPropName,
} from '../dshUiSlotsBridge';

describe('dshUiSlotsBridge 共享导出面', () => {
	it('导出槽位核心、apply、标题解析、标准 hook 名与错误类型', () => {
		expect(typeof SlotCore).toBe('function');
		expect(typeof apply).toBe('function');
		expect(typeof resolveSlotLabel).toBe('function');
		expect(standardHookPropName('locale')).toBe('useLocale');
		expect(new SlotOwnershipError('owner mismatch')).toBeInstanceOf(Error);
		expect(new StaleAuthorizationError('stale authorization')).toBeInstanceOf(Error);
	});
});
