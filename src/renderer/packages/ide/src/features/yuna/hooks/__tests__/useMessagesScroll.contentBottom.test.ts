/**
 * 滚动内容底缓存测试：
 * 1. 缓存几何与 scrollTop 无关，滚动过程目标稳定（锚点不退化）；
 * 2. sticky preflight 保护仅在贴近/超过夹取线时生效；
 * 3. 距离底部/贴底判定口径不变。
 */
import {
	deriveKeepActualBottomIntent,
	derivePinnedBottomIntent,
	measureMessagesScroll,
	resolveContentBottomFromGeometry,
	resolveScrollFollowTarget,
	type MessagesContentBottomGeometry,
} from '../../../../../../agent-chat/src/hooks/useMessagesScroll';

/** 构造内容底几何样本：内容底 820，活动 preflight 顶 400，sticky 高 50 */
function buildGeometry(): MessagesContentBottomGeometry {
	return {
		contentBottomScroll: 820,
		activePreflightTopInTrack: 400,
		stickyUserHeight: 50,
	};
}

describe('resolveContentBottomFromGeometry 锚点稳定', () => {
	it('不同滚动位置返回同一内容底目标', () => {
		const geometry = buildGeometry();
		const options = { protectActivePreflight: false };
		expect(resolveContentBottomFromGeometry({ scrollTop: 0 }, geometry, options)).toBe(820);
		expect(resolveContentBottomFromGeometry({ scrollTop: 500 }, geometry, options)).toBe(820);
		expect(resolveContentBottomFromGeometry({ scrollTop: 820 }, geometry, options)).toBe(820);
	});

	it('sticky preflight 保护在夹取线内夹取、越线后回落到内容底', () => {
		const geometry = buildGeometry();
		// info 夹取上限 = 400 - 50 - 16 = 334
		expect(resolveContentBottomFromGeometry({ scrollTop: 100 }, geometry)).toBe(334);
		expect(resolveContentBottomFromGeometry({ scrollTop: 400 }, geometry)).toBe(820);
	});

	it('无活动 preflight 时不夹取', () => {
		const geometry: MessagesContentBottomGeometry = {
			contentBottomScroll: 600,
			activePreflightTopInTrack: null,
			stickyUserHeight: 50,
		};
		expect(resolveContentBottomFromGeometry({ scrollTop: 0 }, geometry)).toBe(600);
	});
});

describe('measureMessagesScroll', () => {
	it('距离底部与贴底判定口径不变', () => {
		const metrics = measureMessagesScroll({
			scrollHeight: 1000,
			clientHeight: 400,
			scrollTop: 550,
		});
		expect(metrics.maxScroll).toBe(600);
		expect(metrics.distanceFromBottom).toBe(50);
		expect(metrics.nearBottom).toBe(true);
		expect(metrics.canJumpToBottom).toBe(true);
	});
});

describe('derivePinnedBottomIntent', () => {
	it('用户滚回近底时重新建立贴底意图', () => {
		expect(derivePinnedBottomIntent(false, { nearBottom: true }, 'user')).toBe(true);
		expect(derivePinnedBottomIntent(true, { nearBottom: false }, 'user')).toBe(false);
	});

	it('布局变化不会把用户主动上滚后的意图重新拉回', () => {
		expect(derivePinnedBottomIntent(false, { nearBottom: true }, 'layout')).toBe(false);
	});

	it('布局变化保持原有贴底意图', () => {
		expect(derivePinnedBottomIntent(true, { nearBottom: false }, 'layout')).toBe(true);
		expect(derivePinnedBottomIntent(false, { nearBottom: false }, 'programmatic')).toBe(false);
	});
});

describe('用户拖到实际底部后的跟随目标', () => {
	it('实际底部意图生效时，目标不得低于实际可滚动底部', () => {
		expect(
			resolveScrollFollowTarget({
				contentBottomScroll: 700,
				viewportScrollHeight: 1200,
				viewportClientHeight: 400,
				keepActualBottom: true,
			}),
		).toBe(800);
	});

	it('未建立实际底部意图时仍按内容底，避免进入尾部装饰空白', () => {
		expect(
			resolveScrollFollowTarget({
				contentBottomScroll: 700,
				viewportScrollHeight: 1200,
				viewportClientHeight: 400,
				keepActualBottom: false,
			}),
		).toBe(700);
	});

	it('内容底低于实际底部时取内容底', () => {
		expect(
			resolveScrollFollowTarget({
				contentBottomScroll: 900,
				viewportScrollHeight: 1200,
				viewportClientHeight: 400,
				keepActualBottom: true,
			}),
		).toBe(900);
	});

	it('仅用户滚动或程序化落到底部时建立实际底部意图', () => {
		expect(deriveKeepActualBottomIntent(false, { atActualBottom: true }, 'user')).toBe(true);
		expect(deriveKeepActualBottomIntent(true, { atActualBottom: false }, 'user')).toBe(false);
		expect(deriveKeepActualBottomIntent(false, { atActualBottom: true }, 'programmatic')).toBe(
			true,
		);
		expect(deriveKeepActualBottomIntent(false, { atActualBottom: true }, 'layout')).toBe(false);
		expect(deriveKeepActualBottomIntent(true, { atActualBottom: false }, 'programmatic')).toBe(
			true,
		);
	});
});
