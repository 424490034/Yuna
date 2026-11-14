import {
  buildBatchReAddItems,
  buildBatchStopSeedingItems,
  buildMoveResultItems,
  collectExistingRedownloadPaths,
  resolveMagnetCopy,
  resolveRedownloadGuard,
  summarizeBatchReAdd,
  summarizeBatchStopSeeding,
  summarizeMoveResult,
} from '../taskActionFeedback';
import type {
  BatchReAddTaskResponse,
  BatchStopSeedingResponse,
  MoveTasksResponse,
} from '../../../../../../apis/aria2/task';
import type {
  CheckTaskFileExistsResponse,
  GetTaskMagnetResponse,
} from '../../../../../../apis/aria2/query';

/** 任务名称解析 */
const resolveName = (gid: string) => `name-${gid}`;

/** 构造文件检查结果 */
const createTarget = (
  exists: boolean,
  path = 'C:/downloads/demo.zip',
): CheckTaskFileExistsResponse => ({
  exists,
  isDirectory: false,
  size: exists ? 100 : 0,
  paths: [{ path, exists, isDirectory: false, size: exists ? 100 : 0 }],
});

describe('队列移动反馈', () => {
  it('全部任务都在边界时提示位置未变化', () => {
    const response: MoveTasksResponse = {
      moved: [],
      unchanged: ['a'],
      failed: [],
    };

    const feedback = summarizeMoveResult(response);
    const items = buildMoveResultItems(response, resolveName);

    expect(feedback.tone).toBe('info');
    expect(feedback.text).toContain('边界');
    expect(feedback.needsDetail).toBe(true);
    expect(items[0]).toMatchObject({
      key: 'a',
      status: 'skipped',
    });
  });

  it('任务不在等待队列时给出失败原因', () => {
    const response: MoveTasksResponse = {
      moved: [],
      unchanged: [],
      failed: [{ gid: 'a', reason: 'not-waiting' }],
    };

    const feedback = summarizeMoveResult(response);
    const items = buildMoveResultItems(response, resolveName);

    expect(feedback.tone).toBe('error');
    expect(feedback.text).toContain('等待队列');
    expect(items[0].message).toBe('任务不在等待队列中，无法移动');
  });

  it('引擎拒绝时区分部分失败', () => {
    const response: MoveTasksResponse = {
      moved: ['a'],
      unchanged: [],
      failed: [{ gid: 'b', reason: 'engine-rejected' }],
    };

    const feedback = summarizeMoveResult(response);
    const items = buildMoveResultItems(response, resolveName);

    expect(feedback.tone).toBe('warning');
    expect(feedback.text).toContain('已移动 1');
    expect(items.map((item) => item.status)).toEqual(['success', 'failed']);
  });
});

describe('批量重新添加反馈', () => {
  /** 部分失败结果 */
  const response: BatchReAddTaskResponse = {
    results: [
      { gid: 'a', success: true, newGid: 'a2', source: 'uri' },
      { gid: 'b', success: false, error: '文件已存在' },
    ],
    totalCount: 2,
    successCount: 1,
    failedCount: 1,
  };

  it('部分失败时给出数量与首个原因', () => {
    const feedback = summarizeBatchReAdd(response, '重新下载');
    const items = buildBatchReAddItems(response, resolveName, '重新下载');

    expect(feedback.tone).toBe('warning');
    expect(feedback.text).toContain('1 个任务');
    expect(feedback.text).toContain('文件已存在');
    expect(items[0].status).toBe('success');
    expect(items[1].message).toBe('文件已存在');
  });

  it('全部成功时不需要明细', () => {
    const feedback = summarizeBatchReAdd(
      { ...response, results: [response.results[0]], failedCount: 0 },
      '重试',
    );

    expect(feedback.tone).toBe('success');
    expect(feedback.needsDetail).toBe(false);
  });
});

describe('批量停止做种反馈', () => {
  it('构造逐项结果并汇总失败', () => {
    const response: BatchStopSeedingResponse = {
      results: [
        { gid: 'a', success: true, stopped: true },
        { gid: 'b', success: false, error: '任务不在活动状态' },
      ],
      totalCount: 2,
      successCount: 1,
      failedCount: 1,
    };

    const feedback = summarizeBatchStopSeeding(response);
    const items = buildBatchStopSeedingItems(response, resolveName);

    expect(feedback.tone).toBe('warning');
    expect(feedback.text).toContain('任务不在活动状态');
    expect(items[0].message).toBe('已停止做种');
    expect(items[1].status).toBe('failed');
  });
});

describe('重新下载覆盖保护', () => {
  it('目标存在时要求确认并返回路径', () => {
    const guard = resolveRedownloadGuard(createTarget(true));

    expect(guard.requiresConfirm).toBe(true);
    expect(guard.existingPaths).toEqual(['C:/downloads/demo.zip']);
  });

  it('目标不存在时直接执行', () => {
    const guard = resolveRedownloadGuard(createTarget(false));

    expect(guard.requiresConfirm).toBe(false);
    expect(guard.existingPaths).toEqual([]);
  });

  it('汇总多个任务的已存在路径并去重', () => {
    const paths = collectExistingRedownloadPaths([
      { target: createTarget(true, 'C:/a.zip') },
      { target: createTarget(false, 'C:/b.zip') },
      { target: createTarget(true, 'C:/a.zip') },
    ]);

    expect(paths).toEqual(['C:/a.zip']);
  });
});

describe('复制磁力链接结果', () => {
  it('成功时返回磁力链接', () => {
    const response: GetTaskMagnetResponse = {
      gid: 'a',
      magnet: 'magnet:?xt=urn:btih:demo',
      infoHash: 'demo',
      trackers: [],
      source: 'cache',
    };

    expect(resolveMagnetCopy(response)).toEqual({
      text: 'magnet:?xt=urn:btih:demo',
      error: '',
    });
  });

  it('失败时返回后端原因', () => {
    const response: GetTaskMagnetResponse = {
      gid: 'a',
      magnet: null,
      infoHash: '',
      trackers: [],
      source: 'none',
      reason: '任务缺少 info hash',
    };

    expect(resolveMagnetCopy(response)).toEqual({
      text: '',
      error: '任务缺少 info hash',
    });
  });

  it('空响应时返回默认原因', () => {
    expect(resolveMagnetCopy(null)).toEqual({
      text: '',
      error: '无法生成磁力链接',
    });
  });
});
