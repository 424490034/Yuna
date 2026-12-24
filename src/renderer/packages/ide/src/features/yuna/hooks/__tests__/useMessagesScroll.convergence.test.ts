/**
 * 平滑贴底收敛判定：窗口裁剪/内容惰性布局会让滚动目标持续增长，
 * 需以“距目标接近 + 连续稳定”或最大帧数兜底结束，避免停在半途。
 */
import {
	MESSAGES_SMOOTH_CONVERGE_MAX_FRAMES,
	shouldSettleProgrammaticBottomScroll,
} from '../../../../../../agent-chat/src/hooks/useMessagesScroll';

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

	it('follow 续帧：目标不可达但距离持续改善时不中途收敛', () => {
		expect(
			shouldSettleProgrammaticBottomScroll({
				frames: MESSAGES_SMOOTH_CONVERGE_MAX_FRAMES - 1,
				stableFrames: 0,
				distanceToTarget: 40,
			}),
		).toBe(false);
	});

	it('follow 续帧：达到最大帧数兜底停帧', () => {
		expect(
			shouldSettleProgrammaticBottomScroll({
				frames: MESSAGES_SMOOTH_CONVERGE_MAX_FRAMES,
				stableFrames: 0,
				distanceToTarget: 40,
			}),
		).toBe(true);
	});

	it('follow 续帧：距目标接近且连续稳定三帧即停帧', () => {
		expect(
			shouldSettleProgrammaticBottomScroll({
				frames: 8,
				stableFrames: 3,
				distanceToTarget: 1.5,
			}),
		).toBe(true);
	});
});
