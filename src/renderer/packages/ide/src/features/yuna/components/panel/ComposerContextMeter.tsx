import type { ContextEstimate } from '../../utils/contextMeterFormat';
import {
	computeContextMeterRatio,
	formatContextUsageText,
	resolveContextMeterLevel,
} from '../../utils/contextMeterFormat';
import { formatTokenCountShort } from '../../utils/tokenFormat';
import type { TFunction } from '../../i18n';

export type ComposerContextMeterProps = {
	/** 环形进度上限：压缩触发阈值（token；与主进程压缩判定同一刻度） */
	maxTokens: number;
	/** 名义上下文窗口（token；阈值折算前的模型窗口） */
	windowTokens: number;
	usedEstimate: ContextEstimate;
	isDefaultMax: boolean;
	/** 已开启"更大上下文"：详情与无障碍文案优先于 isDefaultMax 分支 */
	isMaxContext?: boolean;
	/** 本轮发生过压缩：详情追加压缩释放量说明，解释「已用」为何回落 */
	compactedThisTurn?: boolean;
	/** 本轮压缩前的历史 token（compactedThisTurn 为 true 时有效） */
	preCompactTokens?: number | null;
	t: TFunction;
};

const R = 7;
const C = 2 * Math.PI * R;

/**
 * 输入区 Git 分支左侧：圆形上下文占用；悬浮提示使用主题色变量，与亮/暗模式一致。
 * 环形进度以「压缩触发阈值」为满格刻度（而非名义窗口），使「已用到达上限」与
 * 「主进程即将触发历史压缩」严格同一刻度；名义窗口在详情中单独标注。
 */
export function ComposerContextMeter({
	maxTokens,
	windowTokens,
	usedEstimate,
	isDefaultMax,
	isMaxContext = false,
	compactedThisTurn = false,
	preCompactTokens = null,
	t,
}: ComposerContextMeterProps) {
	const tokens = usedEstimate.tokens;
	// info 环形比例以压缩阈值为满格，与等级判定同口径
	const ratio = computeContextMeterRatio(tokens, maxTokens);
	const dashOffset = C * (1 - ratio);
	// info 分级与底栏用量条共用同一纯函数：百分比按压缩阈值（环形满格刻度）计算，绝对 token 兜底
	const levelDetail = resolveContextMeterLevel({ used: tokens, limit: maxTokens });
	const level = levelDetail.level;
	const usage = formatContextUsageText({
		used: tokens,
		max: maxTokens,
		percent: levelDetail.percent,
	});
	const stroke =
		level === 'danger'
			? 'var(--void-git-deleted)'
			: level === 'warning'
				? 'var(--void-git-modified)'
				: 'color-mix(in srgb, var(--void-accent) 82%, var(--void-fg-2))';

	const usedStr = usage.used;
	const maxStr = usage.max;
	const percentStr = usage.percent ?? '0';
	const windowStr = formatTokenCountShort(windowTokens);
	const detailKey = isMaxContext
		? 'app.contextMeter.detailMaxContext'
		: isDefaultMax
			? 'app.contextMeter.detailDefault'
			: 'app.contextMeter.detailCustom';
	const detailRaw = t(detailKey, {
		used: usedStr,
		max: maxStr,
		window: windowStr,
		percent: percentStr,
	});
	const detailLines = detailRaw.split('\n').map((line) => line.trim()).filter(Boolean);
	if (compactedThisTurn && preCompactTokens != null && preCompactTokens > tokens) {
		const compactNote = t('app.contextMeter.compactedThisTurn', {
			before: formatTokenCountShort(preCompactTokens),
			after: usedStr,
		});
		if (compactNote) {
			detailLines.push(compactNote);
		}
	}
	if (usedEstimate.pendingAuthoritative) {
		// info 尚无主进程权威用量：明确标注为估算中，避免回退值与权威值切换时被误读为异常增长
		const pendingNote = t('app.contextMeter.confidencePending');
		if (pendingNote) {
			detailLines.push(pendingNote);
		}
	} else if (usedEstimate.confidence !== 'high') {
		const confKey =
			usedEstimate.confidence === 'low'
				? 'app.contextMeter.confidenceLow'
				: 'app.contextMeter.confidenceMedium';
		const confNote = t(confKey);
		if (confNote) {
			detailLines.push(confNote);
		}
	}
	const ariaNote = isMaxContext
		? t('app.contextMeter.ariaMaxContextNote')
		: isDefaultMax
			? t('app.contextMeter.ariaDefaultNote')
			: t('app.contextMeter.ariaCustomNote');
	const ariaSummary = t('app.contextMeter.ariaSummary', {
		used: usedStr,
		max: maxStr,
		percent: percentStr,
		note: ariaNote,
	});

	return (
		<div
			className="ref-composer-context-meter-wrap"
			tabIndex={0}
			role="group"
			aria-label={ariaSummary}
			data-context-level={level}
			data-context-reason={levelDetail.reason}
			data-context-confidence={usedEstimate.confidence}
			data-context-pending={usedEstimate.pendingAuthoritative ? 'true' : 'false'}
		>
			<div className="ref-composer-context-meter" aria-hidden>
				<svg width="22" height="22" viewBox="0 0 22 22">
					<circle
						className="ref-composer-context-meter-track"
						cx="11"
						cy="11"
						r={R}
						fill="none"
						strokeWidth="2.25"
					/>
					<circle
						className="ref-composer-context-meter-progress"
						cx="11"
						cy="11"
						r={R}
						fill="none"
						strokeWidth="2.25"
						stroke={stroke}
						strokeLinecap="round"
						strokeDasharray={C}
						strokeDashoffset={dashOffset}
						transform="rotate(-90 11 11)"
					/>
				</svg>
			</div>
			<div className="ref-composer-context-meter-tip" role="tooltip">
				{detailLines.map((line, i) => (
					<p
						key={i}
						className={
							i === detailLines.length - 1
								? 'ref-composer-context-meter-tip-line ref-composer-context-meter-tip-line--muted'
								: 'ref-composer-context-meter-tip-line'
						}
					>
						{line}
					</p>
				))}
			</div>
		</div>
	);
}
