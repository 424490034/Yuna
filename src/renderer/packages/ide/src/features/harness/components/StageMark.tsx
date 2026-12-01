/**
 * 阶段标记：把后端阶段键渲染为人能读的标签（人不看内部状态码）
 */
import React, { useMemo } from 'react';
import {
	STAGE_LABELS_ZH,
	type StageKey,
} from '../../../../../../../shared/ide/superagent/constants';
import type {
	PersonAction,
	TicketStageName,
} from '../../../../../../../shared/ide/superagent/dto';

/** 阶段标记 Props */
export interface StageMarkProps {
	/** 阶段名 */
	stage: TicketStageName;
	/** 子动作（person 子阶段或 queued） */
	action?: PersonAction | 'queued';
}

/**
 * 把 API 阶段组合归一为内部阶段键。
 * @param stage 阶段名
 * @param action 子动作
 * @returns 阶段键
 */
function toStageKey(stage: TicketStageName, action?: PersonAction | 'queued'): StageKey {
	if (stage === 'person') {
		return action && action !== 'queued' ? (`person/${action}` as StageKey) : 'person/review';
	}
	if (stage === 'working') {
		return action === 'queued' ? 'working/queued' : 'working';
	}
	return stage;
}

/**
 * 阶段标记组件（person 阶段用警示色，ended 静默，其余常规）。
 */
export const StageMark: React.FC<StageMarkProps> = ({ stage, action }) => {
	/** 归一后的阶段键 */
	const stageKey = useMemo(() => toStageKey(stage, action), [stage, action]);
	/** 阶段语气（person 警示 / ended 静默 / 其余常规） */
	const tone = stage === 'person' ? 'person' : stage === 'ended' ? 'ended' : 'normal';

	return (
		<span className={`harness-stage harness-stage-${tone}`} title={stageKey}>
			{STAGE_LABELS_ZH[stageKey]}
		</span>
	);
};

