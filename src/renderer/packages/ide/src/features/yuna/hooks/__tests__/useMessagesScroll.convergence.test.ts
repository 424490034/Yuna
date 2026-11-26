/**
 * 平滑贴底收敛判定：窗口裁剪/内容惰性布局会让滚动目标持续增长，
 * 需以“距目标接近 + 连续稳定”或最大帧数兜底结束，避免停在半途。
 */
import {
	MESSAGES_SMOOTH_CONVERGE_MAX_FRAMES,
	shouldSettleProgrammaticBottomScroll,
} from '../useMessagesScroll';

describe('shouldSettleProgrammaticBottomScroll', () => {
	it('距离目标较远时不收敛', () => {
		expect(
			shouldSettleProgrammaticBottomScroll({ frames: 10, stableFrames: 10, distanceToTarget: 400 }),
		).toBe(false);
	});

	it('距目标接近但稳定帧数不足时不收敛', () => {
		expect(
			shouldSettleProgrammaticBottomScroll({ frames: 10, stableFrames: 1, distanceToTarget: 1 }),
		).toBe(false);
	});

	it('距目标接近且连续稳定三帧后收敛', () => {
		expect(
			shouldSettleProgrammaticBottomScroll({ frames: 12, stableFrames: 3, distanceToTarget: 1 }),
		).toBe(true);
	});

	it('达到最大帧数时兜底收敛', () => {
		expect(
			shouldSettleProgrammaticBottomScroll({
				frames: MESSAGES_SMOOTH_CONVERGE_MAX_FRAMES,
				stableFrames: 0,
				distanceToTarget: 999,
			}),
		).toBe(true);
	});
});
