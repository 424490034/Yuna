/**
 * BriefCard 测试：分节渲染与计数徽标 / 下一步行动默认展开其余收起 / 点击切换 /
 * checkbox 渲染与勾选 / 溯源徽标 / 确认注入 onSendText + injected 终态 /
 * 会议记录打开（fs:readFile 兜底 Modal 展示）/ 继续讨论回调。
 * useDiscussionClient 无关，注入走 props 传 onSendText，React 18 createRoot 环境复用 antd polyfill。
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';
import { MessageChannel as NodeMessageChannel } from 'worker_threads';
import type { DesignBrief } from '../../../../../../agent-chat/src/vendor/shared/ide/discussionSettings';
import { I18nProvider } from '../../../../../../agent-chat/src/i18n';
import { BriefCard } from '../../../../../../agent-chat/src/voice-discussion/components/BriefCard';

// info MessageChannel polyfill（jsdom 未提供，antd 调度依赖）
if (typeof globalThis.MessageChannel === 'undefined') {
  globalThis.MessageChannel = NodeMessageChannel as unknown as typeof MessageChannel;
}

jest.setTimeout(60000);

/** 构造 8+1 节 Brief markdown（含 checkbox 行与元数据节） */
function makeMarkdown(): string {
  return [
    '# Design Brief',
    '### 1. 目标与边界（Human Frame）',
    '- 聚焦：语音讨论功能',
    '',
    '### 2. 根问题（Root Question）',
    '如何落地语音讨论入口？',
    '',
    '### 7. 建议与下一步（Advice & Next Steps）',
    '- [ ] 确认注入',
    '- [ ] 打开会议记录',
    '',
    '### 8. 待澄清（Open Questions）',
    '无',
    '',
    '### 9. 元数据',
    '- 讨论深度：2',
    '- 讨论时长：05:30',
    '- 会话：disc-1',
  ].join('\n');
}

/** 构造 Brief 对象 */
function makeBrief(overrides: Partial<DesignBrief> = {}): DesignBrief {
  return {
    sessionId: 'disc-1',
    markdown: makeMarkdown(),
    rootQuestion: '如何落地语音讨论入口？',
    changeCount: 0,
    injected: false,
    checkpointPath: '.yuna/discussions/disc-1',
    ...overrides,
  };
}

/** 渲染 Brief 卡（I18nProvider 包裹） */
function renderCard(props: Parameters<typeof BriefCard>[0]) {
  return render(
    <I18nProvider>
      <BriefCard {...props} />
    </I18nProvider>,
  );
}

/** window.yunaShell 挂载（fs:readFile mock） */
const shellInvoke = jest.fn();

beforeEach(() => {
  // info #root 容器：EditorThemeModal 挂载点（会议记录兜底 Modal 用）
  document.body.innerHTML = '<div id="root"></div>';
  shellInvoke.mockReset();
  shellInvoke.mockResolvedValue({ ok: true, content: '会议记录全文' });
  (window as unknown as { yunaShell?: unknown }).yunaShell = { invoke: shellInvoke };
});

afterEach(() => {
  delete (window as unknown as { yunaShell?: unknown }).yunaShell;
});

describe('BriefCard', () => {
  it('分节渲染：节标题与计数徽标可见', () => {
    const { container } = renderCard({ brief: makeBrief(), onSendText: jest.fn(), onContinue: jest.fn() });

    expect(screen.getByText('目标与边界（Human Frame）')).toBeInTheDocument();
    expect(screen.getByText('建议与下一步（Advice & Next Steps）')).toBeInTheDocument();
    // info 第 1 节 1 个条目行 → 计数徽标 1
    const counts = container.querySelectorAll<HTMLSpanElement>('.ref-vb-section-count');
    expect(counts[0]?.textContent).toBe('1');
  });

  it('下一步行动默认展开其余节收起；点击切换（grid 折叠语义）', () => {
    const { container } = renderCard({ brief: makeBrief(), onSendText: jest.fn(), onContinue: jest.fn() });

    // info 第 7 节（建议与下一步）默认展开：checkbox 可见
    expect(screen.getByText('确认注入')).toBeInTheDocument();
    // info 第 1 节默认收起：折叠容器无 is-open（grid-template-rows 0fr 视觉隐藏，aria-expanded=false 表可达性）
    const heads = container.querySelectorAll<HTMLButtonElement>('.ref-vb-section-head');
    const firstBody = heads[0]?.parentElement?.querySelector('.ref-vb-section-body');
    expect(heads[0]?.getAttribute('aria-expanded')).toBe('false');
    expect(firstBody?.classList.contains('is-open')).toBe(false);

    // info 点击第 1 节头 → 展开（折叠容器加 is-open）
    fireEvent.click(screen.getByText('目标与边界（Human Frame）'));
    expect(screen.getByText('聚焦：语音讨论功能')).toBeInTheDocument();
    expect(heads[0]?.getAttribute('aria-expanded')).toBe('true');
    expect(firstBody?.classList.contains('is-open')).toBe(true);

    // info 再点击 → 收起（折叠容器移除 is-open）
    fireEvent.click(screen.getByText('目标与边界（Human Frame）'));
    expect(heads[0]?.getAttribute('aria-expanded')).toBe('false');
    expect(firstBody?.classList.contains('is-open')).toBe(false);
  });

  it('checkbox 勾选为本地 state', () => {
    renderCard({ brief: makeBrief(), onSendText: jest.fn(), onContinue: jest.fn() });

    const checkbox = screen.getByRole('checkbox', { name: '确认注入' }) as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    fireEvent.click(checkbox);
    expect(checkbox.checked).toBe(true);
  });

  it('changeCount>0 → 头部溯源徽标', () => {
    renderCard({ brief: makeBrief({ changeCount: 2 }), onSendText: jest.fn(), onContinue: jest.fn() });

    expect(screen.getByText('根问题变更 ×2')).toBeInTheDocument();
    expect(screen.getByText('已确认')).toBeInTheDocument();
  });

  it('复制按钮 → clipboard 写入 markdown 全文', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    renderCard({ brief: makeBrief(), onSendText: jest.fn(), onContinue: jest.fn() });

    fireEvent.click(screen.getByTitle('复制全文'));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(makeMarkdown());
    });
  });

  it('确认注入 → onSendText 带 [Design Brief] 前缀 + injected 终态（动作区收起）', async () => {
    const onSendText = jest.fn().mockResolvedValue(undefined);
    renderCard({ brief: makeBrief(), onSendText, onContinue: jest.fn() });

    // info checkbox 文案与按钮文案同串：按钮以 accessible name 区分（✓ 前缀）
    fireEvent.click(screen.getByRole('button', { name: /确认注入/ }));
    await waitFor(() => {
      expect(onSendText).toHaveBeenCalledTimes(1);
    });
    const sent = onSendText.mock.calls[0]?.[0] as string;
    expect(sent.startsWith('[Design Brief]\n\n')).toBe(true);
    expect(sent).toContain('如何落地语音讨论入口？');

    // info injected 终态：已注入徽标出现，动作区按钮消失
    expect(await screen.findByText(/已注入/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /确认注入/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /继续讨论/ })).not.toBeInTheDocument();
    expect(screen.queryByTitle('查看会议记录')).not.toBeInTheDocument();
  });

  it('会议记录按钮：fs:readFile 读逐字稿并兜底 Modal 展示全文', async () => {
    // info 默认编辑器打开链路不在卡片内（兜底 Modal 内嵌只读展示）
    renderCard({ brief: makeBrief(), onSendText: jest.fn(), onContinue: jest.fn() });

    fireEvent.click(screen.getByTitle('查看会议记录'));
    await waitFor(() => {
      expect(shellInvoke).toHaveBeenCalledWith(
        'fs:readFile',
        '.yuna/discussions/disc-1/discussion.md',
        { rootKey: 'main' },
      );
    });
    // info 兜底 Modal 内嵌只读展示逐字稿全文
    expect(await screen.findByText('会议记录全文')).toBeInTheDocument();
  });

  it('继续讨论 → onContinue 回调', () => {
    const onContinue = jest.fn();
    renderCard({ brief: makeBrief(), onSendText: jest.fn(), onContinue });

    fireEvent.click(screen.getByText('继续讨论'));
    expect(onContinue).toHaveBeenCalledTimes(1);
  });

  it('结束胶囊时长：从元数据节解析 mm:ss', () => {
    renderCard({ brief: makeBrief(), onSendText: jest.fn(), onContinue: jest.fn() });

    const pill = document.querySelector('[data-role="brief-ended-pill"]');
    expect(pill).not.toBeNull();
    expect(pill?.textContent).toContain('语音讨论已结束');
    expect(pill?.textContent).toContain('05:30');
  });

  it('元数据缺失时长 → 结束胶囊不渲染', () => {
    const md = makeMarkdown().replace('- 讨论时长：05:30', '');
    renderCard({
      brief: makeBrief({ markdown: md }),
      onSendText: jest.fn(),
      onContinue: jest.fn(),
    });

    expect(document.querySelector('[data-role="brief-ended-pill"]')).toBeNull();
  });

  it('空「下一步行动」节 → 中性空文案而非逐字稿文案', () => {
    // info 第 7 节正文为空：splitBriefSections 解析为空 body，默认展开应显示中性文案
    const md = makeMarkdown().replace('- [ ] 确认注入\n- [ ] 打开会议记录\n', '');
    renderCard({
      brief: makeBrief({ markdown: md }),
      onSendText: jest.fn(),
      onContinue: jest.fn(),
    });

    expect(screen.getByText('暂无内容')).toBeInTheDocument();
    // info 逐字稿专属文案不得出现在节正文位
    expect(screen.queryByText('会议记录为空或读取失败')).not.toBeInTheDocument();
  });

  it('新 sessionId 的 Brief 传入 → 组件按 key 重挂载，不继承上一卡已注入终态', async () => {
    const onSendText = jest.fn().mockResolvedValue(undefined);
    const first = renderCard({ brief: makeBrief(), onSendText, onContinue: jest.fn() });

    // info 第一卡注入成功转已注入终态
    fireEvent.click(screen.getByRole('button', { name: /确认注入/ }));
    expect(await screen.findByText(/已注入/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /确认注入/ })).not.toBeInTheDocument();

    // info 第二轮新会话 Brief（key 变化 → React 卸载旧卡重挂新卡）：injected 终态不得滞留
    first.unmount();
    renderCard({ brief: makeBrief({ sessionId: 'disc-2' }), onSendText, onContinue: jest.fn() });
    expect(screen.queryByText(/已注入/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /确认注入/ })).toBeInTheDocument();
  });
});
