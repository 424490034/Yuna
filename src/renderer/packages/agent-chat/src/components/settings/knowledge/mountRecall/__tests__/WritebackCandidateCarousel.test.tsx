// info 回写候选单卡左右切换、边界禁用与列表收缩收敛的回归测试
import { fireEvent, render, screen } from '@testing-library/react';
import type {
  KnowledgeWritebackCandidateView,
} from '../../../../../apis/knowledgeWriteback';
import { WritebackCandidateCarousel } from '../WritebackCandidateCarousel';
import type { ReviewAdminController } from '../useReviewAdmin';

/** 构造候选视图 */
function makeCandidate(
  id: string,
  overrides: Partial<KnowledgeWritebackCandidateView> = {},
): KnowledgeWritebackCandidateView {
  return {
    id,
    jobId: `job-${id}`,
    baseId: 1,
    baseName: '工作知识库',
    targetItemId: null,
    action: 'create',
    title: `候选 ${id}`,
    markdown: `${id} 正文`,
    oldText: null,
    reason: '补充了新的工作约定',
    confidence: 0.9,
    status: 'pending',
    reviewNote: '',
    baseVersion: null,
    baseHash: null,
    sourceThreadId: 'thread-1',
    sourceAssistantMessageId: 'message-1',
    appliedItemId: null,
    dedupeKey: `dedupe-${id}`,
    createdAt: 1_700_000_000_000,
    reviewedAt: 0,
    ...overrides,
  };
}

/** 构造审核控制器桩 */
function makeController(
  candidates: KnowledgeWritebackCandidateView[],
  overrides: Partial<ReviewAdminController> = {},
): ReviewAdminController {
  return {
    status: 'pending',
    setStatus: jest.fn(),
    candidates,
    total: candidates.length,
    jobs: [],
    loadingCandidates: false,
    loadingJobs: false,
    busyKey: null,
    refreshCandidates: jest.fn(async () => undefined),
    refreshJobs: jest.fn(async () => undefined),
    review: jest.fn(async () => undefined),
    retryJob: jest.fn(async () => undefined),
    ...overrides,
  };
}

/** 构造候选切换区入参 */
function makeProps(controller: ReviewAdminController) {
  return {
    controller,
    onApprove: jest.fn(),
    onReject: jest.fn(),
    onEdit: jest.fn(),
  };
}

describe('WritebackCandidateCarousel', () => {
  it('仅展示当前候选，可通过左右按钮逐张切换并在两端禁用', () => {
    const controller = makeController([makeCandidate('A'), makeCandidate('B'), makeCandidate('C')]);
    render(<WritebackCandidateCarousel {...makeProps(controller)} />);

    const previous = screen.getByRole('button', { name: '上一张候选' });
    const next = screen.getByRole('button', { name: '下一张候选' });
    expect(screen.getByText('候选 A')).toBeInTheDocument();
    expect(screen.queryByText('候选 B')).not.toBeInTheDocument();
    expect(previous).toBeDisabled();
    expect(next).toBeEnabled();
    expect(screen.getByLabelText('第 1 张，共 3 张')).toHaveTextContent('1 / 3');

    fireEvent.click(next);
    expect(screen.getByText('候选 B')).toBeInTheDocument();
    expect(screen.queryByText('候选 A')).not.toBeInTheDocument();
    expect(previous).toBeEnabled();
    expect(next).toBeEnabled();

    fireEvent.click(next);
    expect(screen.getByText('候选 C')).toBeInTheDocument();
    expect(next).toBeDisabled();
    expect(screen.getByLabelText('第 3 张，共 3 张')).toHaveTextContent('3 / 3');

    fireEvent.click(previous);
    expect(screen.getByText('候选 B')).toBeInTheDocument();
  });

  it('切换审核状态后回到第一张，当前候选被审核移除后自动收敛到上一张', () => {
    const pending = makeController([
      makeCandidate('A'),
      makeCandidate('B'),
      makeCandidate('C'),
    ]);
    const props = makeProps(pending);
    const { rerender } = render(<WritebackCandidateCarousel {...props} />);

    fireEvent.click(screen.getByRole('button', { name: '下一张候选' }));
    fireEvent.click(screen.getByRole('button', { name: '下一张候选' }));
    expect(screen.getByText('候选 C')).toBeInTheDocument();

    const rejected = makeController(
      [makeCandidate('R1', { status: 'rejected' }), makeCandidate('R2', { status: 'rejected' })],
      { status: 'rejected' },
    );
    rerender(<WritebackCandidateCarousel {...props} controller={rejected} />);
    expect(screen.getByText('候选 R1')).toBeInTheDocument();
    expect(screen.getByLabelText('第 1 张，共 2 张')).toHaveTextContent('1 / 2');

    fireEvent.click(screen.getByRole('button', { name: '下一张候选' }));
    expect(screen.getByText('候选 R2')).toBeInTheDocument();

    const shrunk = makeController(
      [makeCandidate('R1', { status: 'rejected' })],
      { status: 'rejected' },
    );
    rerender(<WritebackCandidateCarousel {...props} controller={shrunk} />);
    expect(screen.getByText('候选 R1')).toBeInTheDocument();
    expect(screen.getByLabelText('第 1 张，共 1 张')).toHaveTextContent('1 / 1');
    expect(screen.getByRole('button', { name: '上一张候选' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '下一张候选' })).toBeDisabled();
  });

  it('审核请求或加载期间禁用左右切换，审核回调携带当前卡片', () => {
    const pending = makeController([makeCandidate('A'), makeCandidate('B')]);
    const props = makeProps(pending);
    const { rerender } = render(<WritebackCandidateCarousel {...props} />);

    fireEvent.click(screen.getByRole('button', { name: '下一张候选' }));
    fireEvent.click(screen.getByRole('button', { name: /^check 通过$/ }));
    expect(props.onApprove).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'B' }),
    );

    const busy = makeController(pending.candidates, { busyKey: 'B:approve' });
    rerender(<WritebackCandidateCarousel {...props} controller={busy} />);
    expect(screen.getByRole('button', { name: '上一张候选' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '下一张候选' })).toBeDisabled();

    const loading = makeController(pending.candidates, { loadingCandidates: true });
    rerender(<WritebackCandidateCarousel {...props} controller={loading} />);
    expect(screen.getByText('正在加载候选…')).toBeInTheDocument();
    expect(screen.queryByText('候选 B')).not.toBeInTheDocument();
  });
});
