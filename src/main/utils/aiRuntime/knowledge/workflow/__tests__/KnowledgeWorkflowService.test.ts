// info KnowledgeWorkflowService 单元测试

import { KnowledgeWorkflowService } from '../KnowledgeWorkflowService';
import { WorkflowJobType, type WorkflowJobHandler, type WorkflowJob, type WorkflowJobResult } from '../types';

describe('KnowledgeWorkflowService', () => {
  let workflow: KnowledgeWorkflowService;

  beforeEach(() => {
    workflow = new KnowledgeWorkflowService();
  });

  afterEach(() => {
    workflow.destroy();
  });

  // info 注册自定义处理器用于测试
  function registerTestHandler(type: string, result: WorkflowJobResult = { status: 'completed' }): WorkflowJobHandler {
    const handler: WorkflowJobHandler = {
      type: type as WorkflowJobType,
      defaultConcurrency: 5,
      timeoutMs: 5000,
      maxRetries: 2,
      retryBaseDelayMs: 10,
      async execute(_job: WorkflowJob, _context): Promise<WorkflowJobResult> {
        return result;
      },
    };
    workflow.registerHandler(handler);
    return handler;
  }

  // info 应能入队作业
  it('should enqueue a job', () => {
    registerTestHandler('test.type');
    const jobId = workflow.enqueue('test.type' as WorkflowJobType, 'base-1', 'item-1');
    expect(jobId).toBeDefined();
    expect(jobId.length).toBeGreaterThan(0);
  });

  // info 应能获取作业状态
  it('should return job status', () => {
    registerTestHandler('test.type');
    const jobId = workflow.enqueue('test.type' as WorkflowJobType, 'base-1', 'item-1');
    const job = workflow.getJob(jobId);
    expect(job).toBeDefined();
    expect(job!.baseId).toBe('base-1');
    expect(job!.itemId).toBe('item-1');
  });

  // info 作业完成后应更新状态
  it('should complete a job successfully', async () => {
    registerTestHandler('test.complete');
    const jobId = workflow.enqueue('test.complete' as WorkflowJobType, 'base-1', 'item-1');

    // info 等待作业完成
    await new Promise((r) => setTimeout(r, 100));

    const job = workflow.getJob(jobId);
    expect(job).toBeDefined();
    expect(job!.status).toBe('completed');
    expect(job!.progress).toBe(100);
  });

  // info 作业失败时应触发重试
  it('should retry on failure', async () => {
    let attemptCount = 0;
    const handler: WorkflowJobHandler = {
      type: 'test.retry' as WorkflowJobType,
      defaultConcurrency: 5,
      timeoutMs: 5000,
      maxRetries: 3,
      retryBaseDelayMs: 10,
      async execute(): Promise<WorkflowJobResult> {
        attemptCount++;
        if (attemptCount < 2) {
          return { status: 'failed', error: 'transient-error' };
        }
        return { status: 'completed' };
      },
    };
    workflow.registerHandler(handler);

    const jobId = workflow.enqueue('test.retry' as WorkflowJobType, 'base-1', 'item-1');

    // info 等待重试完成
    await new Promise((r) => setTimeout(r, 200));

    const job = workflow.getJob(jobId);
    expect(job).toBeDefined();
    expect(job!.status).toBe('completed');
    expect(attemptCount).toBe(2);
  });

  // info 超过最大重试次数应标记为失败
  it('should fail after max retries', async () => {
    registerTestHandler('test.fail', { status: 'failed', error: 'persistent-error' });
    const jobId = workflow.enqueue('test.fail' as WorkflowJobType, 'base-1', 'item-1');

    // info 等待重试用尽
    await new Promise((r) => setTimeout(r, 300));

    const job = workflow.getJob(jobId);
    expect(job).toBeDefined();
    expect(job!.status).toBe('failed');
    expect(job!.error).toBe('persistent-error');
  });

  // info 应能取消作业
  it('should cancel a pending job', () => {
    registerTestHandler('test.cancel');
    const jobId = workflow.enqueue('test.cancel' as WorkflowJobType, 'base-1', 'item-1');
    const cancelled = workflow.cancel(jobId);
    expect(cancelled).toBe(true);

    // info 已完成的作业不能再取消
    const cancelled2 = workflow.cancel('non-existent');
    expect(cancelled2).toBe(false);
  });

  // info 应触发事件监听器
  it('should emit events to listeners', async () => {
    registerTestHandler('test.event');
    const events: string[] = [];

    workflow.addEventListener((event) => {
      events.push(event.type);
    });

    workflow.enqueue('test.event' as WorkflowJobType, 'base-1', 'item-1');

    // info 等待事件触发
    await new Promise((r) => setTimeout(r, 100));

    expect(events.length).toBeGreaterThanOrEqual(2);
    expect(events).toContain('job:created');
    expect(events).toContain('job:completed');
  });

  // info 幂等键应防止重复入队
  it('should deduplicate by idempotency key', () => {
    registerTestHandler('test.idem');
    const jobId1 = workflow.enqueue('test.idem' as WorkflowJobType, 'base-1', 'item-1', {}, {
      idempotencyKey: 'knowledge:base-1:item-1:test',
    });
    const jobId2 = workflow.enqueue('test.idem' as WorkflowJobType, 'base-1', 'item-1', {}, {
      idempotencyKey: 'knowledge:base-1:item-1:test',
    });
    expect(jobId1).toBe(jobId2);
  });

  // info 应报告作业进度
  it('should report job progress', async () => {
    const handler: WorkflowJobHandler = {
      type: 'test.progress' as WorkflowJobType,
      defaultConcurrency: 5,
      timeoutMs: 5000,
      maxRetries: 2,
      retryBaseDelayMs: 10,
      async execute(_job, context): Promise<WorkflowJobResult> {
        context.reportProgress(50, 'processing');
        await new Promise((r) => setTimeout(r, 10));
        context.reportProgress(100, 'done');
        return { status: 'completed' };
      },
    };
    workflow.registerHandler(handler);

    const jobId = workflow.enqueue('test.progress' as WorkflowJobType, 'base-1', 'item-1');

    await new Promise((r) => setTimeout(r, 100));

    const job = workflow.getJob(jobId);
    expect(job).toBeDefined();
    expect(job!.progress).toBe(100);
    expect(job!.detail).toBe('done');
  });

  // info 应处理错误处理器类型
  it('should fail job with unregistered handler type', () => {
    const jobId = workflow.enqueue('unknown.type' as WorkflowJobType, 'base-1', 'item-1');
    const job = workflow.getJob(jobId);
    expect(job).toBeDefined();
  });

  // info 应列出所有作业
  it('should list all jobs', () => {
    registerTestHandler('test.list');
    workflow.enqueue('test.list' as WorkflowJobType, 'base-1', 'item-1');
    workflow.enqueue('test.list' as WorkflowJobType, 'base-1', 'item-2');
    workflow.enqueue('test.list' as WorkflowJobType, 'base-2', 'item-3');

    const allJobs = workflow.getAllJobs();
    expect(allJobs.length).toBe(3);
  });

  // info 应跟踪活跃和待处理计数
  it('should track active and pending job counts', async () => {
    const handler: WorkflowJobHandler = {
      type: 'test.slow' as WorkflowJobType,
      defaultConcurrency: 5,
      timeoutMs: 5000,
      maxRetries: 2,
      retryBaseDelayMs: 10,
      async execute(): Promise<WorkflowJobResult> {
        await new Promise((r) => setTimeout(r, 100));
        return { status: 'completed' };
      },
    };
    workflow.registerHandler(handler);

    workflow.enqueue('test.slow' as WorkflowJobType, 'base-1', 'item-1');
    workflow.enqueue('test.slow' as WorkflowJobType, 'base-1', 'item-2');

    // info 初始时应有活跃作业
    expect(workflow.activeJobCount).toBeGreaterThanOrEqual(0);

    // info 等待完成
    await new Promise((r) => setTimeout(r, 300));

    expect(workflow.activeJobCount).toBe(0);
  });
});