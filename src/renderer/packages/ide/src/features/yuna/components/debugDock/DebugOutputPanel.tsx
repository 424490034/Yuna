// info Dock 输出区：拉取调试输出（action: output）与求值结果展示

import { Button } from 'antd';
import { useI18n } from '../../../../../../agent-chat/src/i18n';
import { EmptyHint, PreBlock, SectionHeader, SectionTitle, ToolbarGroup } from './debugDock.styles';

/** 输出区 props */
export interface DebugOutputPanelProps {
	/** 调试输出文本 */
	outputText: string;
	/** 求值结果文本 */
	evalResult: string;
	/** 是否正在拉取输出 */
	loading: boolean;
	/** 拉取输出 */
	onFetchOutput: () => void;
	/** 清空输出 */
	onClearOutput: () => void;
}

/** 输出区 */
export function DebugOutputPanel(props: DebugOutputPanelProps) {
	const { outputText, evalResult, loading, onFetchOutput, onClearOutput } = props;
	const { t } = useI18n();
	return (
		<>
			<SectionHeader>
				<SectionTitle>{t('agent.debug.output')}</SectionTitle>
				<ToolbarGroup>
					<Button size="small" loading={loading} onClick={onFetchOutput}>
						{t('agent.debug.refresh')}
					</Button>
					<Button size="small" disabled={outputText === ''} onClick={onClearOutput}>
						{t('agent.debug.clear')}
					</Button>
				</ToolbarGroup>
			</SectionHeader>
			{outputText === '' ? (
				<EmptyHint>{t('agent.debug.noOutput')}</EmptyHint>
			) : (
				<PreBlock>{outputText}</PreBlock>
			)}
			<SectionHeader>
				<SectionTitle>{t('agent.debug.evaluateResult')}</SectionTitle>
			</SectionHeader>
			{evalResult === '' ? <EmptyHint>{t('agent.debug.noEvalResult')}</EmptyHint> : <PreBlock>{evalResult}</PreBlock>}
		</>
	);
}
