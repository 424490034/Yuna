/**
 * GptSovitsTrainProgress.test — 训练分阶段进度卡
 */
import { cleanup, render } from '@testing-library/react';
import '@testing-library/jest-dom';
import { I18nProvider } from '../../../../../../../../../agent-chat/src/i18n';
import { GptSovitsTrainProgress } from '../../../../../../../../../agent-chat/src/components/settings/tools/gptsovits/GptSovitsTrainProgress';

/** 渲染进度卡 */
function renderProgress(status: Parameters<typeof GptSovitsTrainProgress>[0]['status'], running = false) {
  return render(
    <I18nProvider>
      <GptSovitsTrainProgress
        status={status}
        running={running}
        forceBusy={false}
        onForceStart={() => undefined}
      />
    </I18nProvider>,
  );
}

describe('GptSovitsTrainProgress', () => {
  afterEach(cleanup);

  it('按 stage 标记已完成与当前阶段', () => {
    const { container } = renderProgress({
      phase: 'asr',
      stage: 'asr',
      stage_label: '语音识别',
      percent: 26,
      running: true,
      started: Math.floor(Date.now() / 1000),
    });

    const steps = container.querySelectorAll('.ref-gptsovits-train-step');
    expect(steps).toHaveLength(8);
    expect(steps[0]).toHaveClass('is-done');
    expect(steps[3]).toHaveClass('is-now');
    expect(steps[4]).toHaveClass('is-todo');
  })

  it('完成后全部阶段标记完成', () => {
    const { container } = renderProgress({
      phase: 'register',
      stage: 'register',
      percent: 100,
      running: false,
      ok: true,
    });

    const steps = container.querySelectorAll('.ref-gptsovits-train-step');
    expect(steps).toHaveLength(8);
    for (const step of Array.from(steps)) {
      expect(step).toHaveClass('is-done');
    }
  })
})
