/**
 * CleanseStatusCard 单测 — CL5 状态卡与完成卡
 * 覆盖：运行中计数与停止入口、完成卡已修复/未修复/跳过、失败态、无运行零痕迹。
 */
import type { ReactElement } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '../../../../../../../agent-chat/src/i18n/I18nContext';
import { CleanseStatusCard } from '../CleanseStatusCard';
import { createCleanseSnapshot } from '../../../../../../../agent-chat/src/utils/cleanseProgressCore';
import type { CleanseRunSnapshot } from '../../../../../../../agent-chat/src/types/cleanseTypes';

/** 构造运行态快照 */
function makeSnapshot(partial: Partial<CleanseRunSnapshot>): CleanseRunSnapshot {
	return { ...createCleanseSnapshot('run-1'), ...partial };
}

/** 以中文 i18n 环境渲染 */
function renderCard(element: ReactElement) {
	return render(<I18nProvider>{element}</I18nProvider>);
}

describe('CleanseStatusCard', () => {
	it('无运行渲染 null', () => {
		const { container } = renderCard(
			<CleanseStatusCard cleanse={null} onStop={jest.fn()} onDismiss={jest.fn()} />,
		);
		expect(container).toBeEmptyDOMElement();
	});

	it('运行中展示轮次批次与已修复/未修复/跳过计数并可停止', () => {
		const onStop = jest.fn();
		renderCard(
			<CleanseStatusCard
				cleanse={makeSnapshot({
					phase: 'running',
					round: 2,
					currentBatch: 1,
					totalBatches: 3,
					repaired: 4,
					remaining: 2,
					unlocatable: 1,
					skipped: [{ label: 'cargo clippy (.)', language: 'Rust', reason: 'executable not found' }],
				})}
				onStop={onStop}
				onDismiss={jest.fn()}
			/>,
		);
		expect(screen.getByRole('status')).toBeInTheDocument();
		expect(screen.getByText('第 2 轮')).toBeInTheDocument();
		expect(screen.getByText('批次 1/3')).toBeInTheDocument();
		expect(screen.getByText('4')).toBeInTheDocument();
		expect(screen.getAllByText('2')).toHaveLength(2);
		fireEvent.click(screen.getByRole('button', { name: '停止清理修复（等效 /cleanse stop）' }));
		expect(onStop).toHaveBeenCalledTimes(1);
	});

	it('完成卡展示已修复/未修复/跳过并可关闭', () => {
		const onDismiss = jest.fn();
		renderCard(
			<CleanseStatusCard
				cleanse={makeSnapshot({
					phase: 'done',
					repaired: 5,
					remaining: 1,
					unlocatable: 2,
					skipped: [{ label: 'tsc', language: 'TypeScript', reason: 'executable not found' }],
				})}
				onStop={jest.fn()}
				onDismiss={onDismiss}
			/>,
		);
		expect(screen.getByText('清理完成 · 仍有残留')).toBeInTheDocument();
		expect(screen.getByText('5')).toBeInTheDocument();
		expect(screen.getByText('1')).toBeInTheDocument();
		expect(screen.getByText('3')).toBeInTheDocument();
		expect(screen.getByText(/tsc：executable not found/)).toBeInTheDocument();
		fireEvent.click(screen.getByRole('button', { name: '关闭' }));
		expect(onDismiss).toHaveBeenCalledTimes(1);
	});

	it('失败态展示原因', () => {
		renderCard(
			<CleanseStatusCard
				cleanse={makeSnapshot({ phase: 'failed', error: '扫描失败' })}
				onStop={jest.fn()}
				onDismiss={jest.fn()}
			/>,
		);
		expect(screen.getByRole('alert')).toHaveTextContent('扫描失败');
	});
});
