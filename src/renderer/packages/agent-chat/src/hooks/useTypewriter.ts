import { startTransition, useCallback, useEffect, useRef, useState } from 'react';

const FRAME_MS = 1000 / 60;
const TARGET_LAG_SECONDS = 0.55;
const FINISH_EXTRA_CHARS = 100;
const INITIAL_CHARS_PER_SECOND = 100;
const VELOCITY_SMOOTHING = 0.99;
const VELOCITY_GRAVITY = 1e-5;
const EPSILON = 0.01;
/** 到达历史保留上限：长回复只保留近期窗口，避免每帧扫描无限增长的历史 */
const MAX_ARRIVALS = 600;
/** 打字机提交间隔：30fps，避免每帧都触发 markdown 重解析 */
const COMMIT_INTERVAL_MS = 1000 / 30;

type Arrival = [seconds: number, chars: number];

type TypewriterOptions = {
	/** Initial visible prefix when the hook first mounts active. Defaults to the full text. */
	initialDisplayedText?: string;
};

/** 在到达历史中二分查找「时间严格小于 deadline」的最后一个字符计数 */
function resolveArrivalMinChars(arrivals: Arrival[], deadlineSeconds: number): number {
	let low = 0;
	let high = arrivals.length;
	while (low < high) {
		const mid = (low + high) >>> 1;
		if (arrivals[mid]![0] < deadlineSeconds) {
			low = mid + 1;
		} else {
			high = mid;
		}
	}
	return low > 0 ? arrivals[low - 1]![1] : 0;
}

function solveRevealPosition(
	fn: (value: number) => number,
	lower: number,
	upper: number,
	epsilon = EPSILON
): number {
	if (lower === upper) return lower;

	let low = lower;
	let high = upper;
	let lowValue = fn(low);
	let highValue = fn(high);

	if (low >= high || lowValue > epsilon || highValue < -epsilon) {
		return lower;
	}

	for (let i = 0; i < 32 && lowValue < -epsilon; i += 1) {
		const mid = (low + high) / 2;
		const midValue = fn(mid);

		if (midValue <= 0) {
			low = mid;
			lowValue = midValue;
		} else {
			high = mid;
			highValue = midValue;
		}
	}

	return low;
}

export function useTypewriter(fullText: string, active: boolean, options?: TypewriterOptions): string {
	const initialDisplayed =
		active && options?.initialDisplayedText != null
			? options.initialDisplayedText
			: fullText;
	const safeInitialDisplayed = fullText.startsWith(initialDisplayed) ? initialDisplayed : '';
	const [displayed, setDisplayed] = useState(safeInitialDisplayed);
	const fullRef = useRef(fullText);
	const displayedRef = useRef(safeInitialDisplayed);
	const revealedRef = useRef(safeInitialDisplayed.length);
	const velocityRef = useRef(INITIAL_CHARS_PER_SECOND);
	const lastTickSecondsRef = useRef(0);
	const streamStartRef = useRef(0);
	const arrivalsRef = useRef<Arrival[]>([[-9999, 0]]);
	const scheduleRef = useRef<number | null>(null);
	const lastCommitAtRef = useRef(0);

	const commitDisplayed = useCallback((value: string) => {
		if (displayedRef.current === value) return;
		displayedRef.current = value;
		// info 打字机渲染降为可中断更新：输入/滚动优先，长文本解析不再阻塞输入
		startTransition(() => {
			setDisplayed(value);
		});
	}, []);

	const stop = useCallback(() => {
		if (scheduleRef.current !== null) {
			cancelAnimationFrame(scheduleRef.current);
			scheduleRef.current = null;
		}
	}, []);

	const scheduleNext = useCallback((callback: () => void) => {
		scheduleRef.current = requestAnimationFrame(callback);
	}, []);

	const revealAll = useCallback(() => {
		revealedRef.current = fullRef.current.length;
		commitDisplayed(fullRef.current);
	}, [commitDisplayed]);

	useEffect(() => {
		const previousText = fullRef.current;
		const previousLength = previousText.length;
		fullRef.current = fullText;

		if (!active) {
			stop();
			revealAll();
			return;
		}

		const now = performance.now();
		if (!fullText.startsWith(previousText) || revealedRef.current > fullText.length) {
			streamStartRef.current = now;
			lastTickSecondsRef.current = 0;
			velocityRef.current = INITIAL_CHARS_PER_SECOND;
			revealedRef.current = Math.min(revealedRef.current, fullText.length);
			arrivalsRef.current = [[-9999, 0], [0, fullText.length]];
		} else if (fullText.length !== previousLength) {
			if (streamStartRef.current === 0) {
				streamStartRef.current = now;
			}
			const nextArrivals: Arrival[] = [
				...arrivalsRef.current,
				[(now - streamStartRef.current) / 1000, fullText.length],
			];
			arrivalsRef.current =
				nextArrivals.length > MAX_ARRIVALS
					? nextArrivals.slice(nextArrivals.length - MAX_ARRIVALS)
					: nextArrivals;
		}

		// info 页签隐藏期间 rAF 停摆：直接全显内容不滞留进度，恢复可见后新 token 由 effect 重新调度
		if (document.hidden) {
			revealAll();
			return stop;
		}

		const animate = () => {
			const currentText = fullRef.current;
			const totalLength = currentText.length;

			if (streamStartRef.current === 0) {
				streamStartRef.current = performance.now();
			}

			// info 已追平文本即停止 rAF；后续新 token 由 fullText 变化重新调度
			if (revealedRef.current >= totalLength) {
				revealAll();
				scheduleRef.current = null;
				return;
			}

			// info 页签隐藏期间 rAF 停摆：直接全显内容，保证隐藏期间不滞留打字进度
			if (document.hidden) {
				revealAll();
				scheduleRef.current = null;
				return;
			}

			const nowSeconds = (performance.now() - streamStartRef.current) / 1000;
			const previousSeconds = lastTickSecondsRef.current || Math.max(0, nowSeconds - FRAME_MS / 1000);
			const elapsedSeconds = Math.max(1 / 240, nowSeconds - previousSeconds);
			const maxChars = Math.min(totalLength + FINISH_EXTRA_CHARS, totalLength);
			const deadlineSeconds = 0.9 * nowSeconds - TARGET_LAG_SECONDS;
			const minChars = resolveArrivalMinChars(arrivalsRef.current, deadlineSeconds);

			const lower = Math.max(minChars, revealedRef.current);
			const upper = Math.max(lower, maxChars);

			let nextReveal = upper;
			if (upper > lower) {
				nextReveal = solveRevealPosition((candidate) => {
					const instantaneousVelocity = (candidate - revealedRef.current) / elapsedSeconds;
					const inverseElapsed = 1 / elapsedSeconds;
					return (
						2 * VELOCITY_GRAVITY * inverseElapsed *
							(instantaneousVelocity - velocityRef.current) -
						1 / Math.max(EPSILON, candidate - minChars) +
						1 / Math.max(EPSILON, totalLength + FINISH_EXTRA_CHARS - candidate)
					);
				}, lower, upper);
			}

			const instantaneousVelocity = (nextReveal - revealedRef.current) / elapsedSeconds;
			velocityRef.current =
				VELOCITY_SMOOTHING * velocityRef.current +
				(1 - VELOCITY_SMOOTHING) * instantaneousVelocity;
			revealedRef.current = Math.max(nextReveal, revealedRef.current);
			lastTickSecondsRef.current = nowSeconds;

			const nextPos = Math.min(totalLength, Math.ceil(revealedRef.current));
			const nowMs = performance.now();
			// info 追平立即提交；流式中按 30fps 提交，减少 markdown 重解析次数
			if (nextPos >= totalLength || nowMs - lastCommitAtRef.current >= COMMIT_INTERVAL_MS) {
				lastCommitAtRef.current = nowMs;
				commitDisplayed(currentText.slice(0, nextPos));
			}

			// info 未追平才继续调度；追平后停帧，避免空闲动画常驻占用主线程
			if (nextPos < totalLength) {
				scheduleNext(animate);
			} else {
				scheduleRef.current = null;
			}
		};

		if (scheduleRef.current === null) {
			scheduleNext(animate);
		}

		return stop;
	}, [active, fullText, revealAll, stop, commitDisplayed, scheduleNext]);

	return active ? displayed : fullText;
}
