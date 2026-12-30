// info 回写审核面板筛选、刷新锁定与当前状态刷新的回归测试
import { fireEvent, render, screen } from '@testing-library/react';
import type {
  KnowledgeWritebackCandidateView,
} from '../../../../../apis/knowledgeWriteback';
import { WritebackReviewPanel } from '../WritebackReviewPanel';
import type { ReviewAdminController } from '../useReviewAdmin';

jest.mock('../CandidateEditModal', () => ({
  CandidateEditModal: () => null,
}));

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
    reason: '补充新的工作约定',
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

describe('WritebackReviewPanel', () => {
  it('在已通过页签刷新时按当前状态请求候选，而不是回退到待审核', () => {
    const controller = makeController(
      [makeCandidate('A', { status: 'approved' })],
      { status: 'approved' },
    );
    render(<WritebackReviewPanel controller={controller} />);

    fireEvent.click(screen.getByRole('button', { name: '刷新候选与任务' }));
    expect(controller.refreshCandidates).toHaveBeenCalledWith('approved');
    expect(controller.refreshJobs).toHaveBeenCalledTimes(1);
  });

  it('审核请求进行中禁用筛选与刷新，防止旧状态覆盖当前筛选结果', () => {
    const controller = makeController(
      [makeCandidate('A', { status: 'pending' })],
      { busyKey: 'A:approve' },
    );
    const { container, rerender } = render(
      <WritebackReviewPanel controller={controller} />,
    );

    const refreshButton = screen.getByRole('button', { name: '刷新候选与任务' });
    expect(refreshButton).toBeDisabled();
    expect(container.querySelector('.ant-segmented')).toHaveClass('ant-segmented-disabled');
    fireEvent.click(screen.getByText('已通过'));
    expect(controller.setStatus).not.toHaveBeenCalled();

    const loading = makeController(controller.candidates, { loadingCandidates: true });
    rerender(<WritebackReviewPanel controller={loading} />);
    expect(screen.getByRole('button', { name: '刷新候选与任务' })).toBeDisabled();
    expect(container.querySelector('.ant-segmented')).toHaveClass('ant-segmented-disabled');
  });
});
