/**
 * @jest-environment node
 */
// info TraceStorageService 分页查询测试
// info 使用真实 NDJSON 文件覆盖：历史分页、游标稳定、内存实时合并、文件缺失降级

import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// info mock logger 模块，避免 config/appPath 依赖链
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: () => {},
    warn: () => {},
    error: () => {},
    debug: () => {},
  },
}));

import { TraceStorageService } from '../TraceStorageService';
import { writeTraceFile } from '../traceFileWriter';
import type { SpanEntity } from '../../traceCore/types/config';

// info 构造测试 span
function createSpan(overrides: Partial<SpanEntity> = {}): SpanEntity {
  return {
    id: overrides.id ?? 'span-1',
    traceId: overrides.traceId ?? 'trace-1',
    topicId: overrides.topicId ?? 'topic-1',
    parentId: overrides.parentId ?? '',
    name: overrides.name ?? overrides.id ?? 'span',
    status: overrides.status ?? 'UNSET',
    kind: overrides.kind ?? 'INTERNAL',
    attributes: overrides.attributes ?? {},
    isEnd: overrides.isEnd ?? true,
    events: overrides.events ?? [],
    startTime: overrides.startTime ?? 0,
    endTime: overrides.endTime ?? null,
    links: overrides.links ?? [],
    modelName: overrides.modelName ?? '',
  };
}

describe('TraceStorageService 分页查询', () => {
  // info 每个用例独立根目录，避免文件残留影响
  let traceRootDir: string;
  let service: TraceStorageService;

  beforeEach(async () => {
    traceRootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'trace-paging-'));
    service = new TraceStorageService(traceRootDir);
    service.setActivated(true);
  });

  afterEach(async () => {
    await fs.rm(traceRootDir, { recursive: true, force: true });
  });

  // info 写入 5 条历史 span 供分页用例使用
  async function writeHistory(): Promise<void> {
    const spans = ['h1', 'h2', 'h3', 'h4', 'h5'].map((id) => createSpan({ id, name: id }));
    await writeTraceFile({ traceRootDir, spans, topicId: 'topic-1', traceId: 'trace-1' });
  }

  // info 历史文件分页无重复、游标可用
  it('历史文件分页无重复且游标连续', async () => {
    await writeHistory();

    const first = await service.getSpanPage('topic-1', 'trace-1', { limit: 2 });
    expect(first.spans.map((span) => span.id)).toEqual(['h1', 'h2']);
    expect(first.hasMore).toBe(true);
    expect(first.nextCursor).toBe('h2');

    const second = await service.getSpanPage('topic-1', 'trace-1', {
      limit: 2,
      cursor: first.nextCursor ?? undefined,
    });
    expect(second.spans.map((span) => span.id)).toEqual(['h3', 'h4']);

    const third = await service.getSpanPage('topic-1', 'trace-1', {
      limit: 2,
      cursor: second.nextCursor ?? undefined,
    });
    expect(third.spans.map((span) => span.id)).toEqual(['h5']);
    expect(third.hasMore).toBe(false);
  });

  // info 内存实时覆盖历史同 id，实时新增追加到尾部
  it('内存实时覆盖与新增合并到分页结果', async () => {
    await writeHistory();
    service.saveEntity(createSpan({ id: 'h3', name: 'h3-live' }));
    service.saveEntity(createSpan({ id: 'live-1', name: 'live-1' }));

    const all = await service.getSpans('topic-1', 'trace-1');
    expect(all.map((span) => span.id)).toEqual(['h1', 'h2', 'h3', 'h4', 'h5', 'live-1']);
    expect(all.find((span) => span.id === 'h3')?.name).toBe('h3-live');
  });

  // info 游标跨页期间追加实时 span 不产生重复
  it('分页过程中追加实时 span 不重复', async () => {
    await writeHistory();

    const first = await service.getSpanPage('topic-1', 'trace-1', { limit: 3 });
    expect(first.spans.map((span) => span.id)).toEqual(['h1', 'h2', 'h3']);

    service.saveEntity(createSpan({ id: 'live-2', name: 'live-2' }));
    const second = await service.getSpanPage('topic-1', 'trace-1', {
      limit: 3,
      cursor: first.nextCursor ?? undefined,
    });

    expect(second.spans.map((span) => span.id)).toEqual(['h4', 'h5', 'live-2']);
    expect(second.hasMore).toBe(false);
  });

  // info 文件缺失或游标失效时降级，不阻塞读取
  it('文件缺失与失效游标降级为空页', async () => {
    const missing = await service.getSpanPage('topic-x', 'trace-x', { limit: 5 });
    expect(missing).toEqual({ spans: [], nextCursor: null, hasMore: false });

    await writeHistory();
    const invalid = await service.getSpanPage('topic-1', 'trace-1', {
      limit: 5,
      cursor: 'missing-id',
    });
    expect(invalid.spans).toEqual([]);
  });
});
