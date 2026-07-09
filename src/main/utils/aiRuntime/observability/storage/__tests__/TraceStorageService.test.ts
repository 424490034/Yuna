/**
 * @jest-environment node
 */
// info TraceStorageService 单元测试
// info 覆盖：saveEntity 新增/更新、modelName 父继承、setTopicId、activated、clear、attributes 深合并
// info 简化策略：mock logger/fileWriter/historyReader/merger；保留真实 TraceSpanStore
// info Y8 修复延伸后：saveEntity 更新路径走 updateEntity → 用合并后的 savedEntity 调用 updateModelName
// info   因此 Y8 修复（updateEntity 内 undefined 跳过 + attributes 深合并）可通过 saveEntity 外部观测

import { beforeEach, describe, expect, it } from '@jest/globals';

// info mock logger 模块（避免 config.ts / appPath 依赖链）
// info 路径：storage/__tests__/ → 4 个 ../ → utils/logger
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: () => {},
    warn: () => {},
    error: () => {},
    debug: () => {},
  },
}));

// info mock traceFileWriter — 避免真实文件 IO
jest.mock('../traceFileWriter', () => ({
  writeTraceFile: jest.fn(async () => {}),
  getTraceFilePath: jest.fn(() => '/mock/path.jsonl'),
  cleanTraceDir: jest.fn(async () => {}),
}));

// info mock traceHistoryReader — 避免真实文件读取
jest.mock('../traceHistoryReader', () => ({
  getHistoryData: jest.fn(async () => []),
}));

// info mock spanMerger — 简化合并逻辑，直接拼接便于断言
jest.mock('../spanMerger', () => ({
  mergeSpansById: jest.fn((history: unknown[], incoming: unknown[]) => [
    ...(history as []),
    ...(incoming as []),
  ]),
}));

import { TraceStorageService } from '../TraceStorageService';
import type { SpanEntity } from '../../traceCore/types/config';

// info 构造测试 span — 接受覆盖参数避免每次手写完整对象
function createTestSpan(overrides: Partial<SpanEntity> = {}): SpanEntity {
  return {
    id: overrides.id ?? 'span-1',
    traceId: overrides.traceId ?? 'trace-1',
    topicId: overrides.topicId ?? 'topic-1',
    parentId: overrides.parentId ?? '',
    name: overrides.name ?? 'test.span',
    status: overrides.status ?? 'UNSET',
    kind: overrides.kind ?? 'INTERNAL',
    attributes: overrides.attributes ?? {},
    isEnd: overrides.isEnd ?? true,
    events: overrides.events ?? [],
    startTime: overrides.startTime ?? 0,
    endTime: overrides.endTime ?? null,
    links: overrides.links ?? [],
    usage: overrides.usage,
    modelName: overrides.modelName ?? '',
  };
}

describe('TraceStorageService', () => {
  // info 每个用例前创建独立 service，避免相互污染
  let service: TraceStorageService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new TraceStorageService('/tmp/test-traces');
    // info 默认激活，避免每个用例重复设置
    service.setActivated(true);
  });

  // info AC-01: saveEntity 新增 — store 中无此 span 时直接写入
  it('saveEntity 新增 — store 中无此 span 时直接写入', () => {
    const span = createTestSpan({ id: 's1', name: 'new.span' });
    service.saveEntity(span);
    // info 通过 getSpans 间接验证（store 是私有字段，无法直接访问）
    // info 但 getSpans 会调用 mocked getHistoryData + mergeSpansById
    return service.getSpans('topic-1', 'trace-1').then((spans) => {
      expect(spans).toHaveLength(1);
      expect(spans[0].id).toBe('s1');
      expect(spans[0].name).toBe('new.span');
    });
  });

  // info AC-02: saveEntity 更新 — store 中已有此 span 时走 updateEntity 合并
  it('saveEntity 更新 — 已有 span 时合并字段而非整体覆盖', () => {
    // info 先写入初始 span
    const initial = createTestSpan({ id: 's1', name: 'initial.span', status: 'OK' });
    service.saveEntity(initial);
    // info 再用相同 id 写入更新（status 变化，name 变化）
    const updated = createTestSpan({ id: 's1', name: 'updated.span', status: 'ERROR' });
    service.saveEntity(updated);
    return service.getSpans('topic-1', 'trace-1').then((spans) => {
      expect(spans).toHaveLength(1);
      // info last-wins 字段被更新
      expect(spans[0].name).toBe('updated.span');
      expect(spans[0].status).toBe('ERROR');
    });
  });

  // info AC-03: modelName 父继承 — 子 span 无 modelName 时从父 span 继承
  // info 此行为由 updateModelName 实现，是可通过 saveEntity 外部观测的真实行为
  it('saveEntity — 子 span 从父 span 继承 modelName', () => {
    // info 先写入父 span，带 modelName
    const parent = createTestSpan({
      id: 'parent',
      traceId: 't1',
      topicId: 'topic-1',
      modelName: 'gpt-4',
    });
    service.saveEntity(parent);
    // info 子 span 不带 modelName，parentId 指向父 span
    const child = createTestSpan({
      id: 'child',
      traceId: 't1',
      topicId: 'topic-1',
      parentId: 'parent',
      modelName: '',
    });
    service.saveEntity(child);
    return service.getSpans('topic-1', 't1').then((spans) => {
      // info 子 span 应从父 span 继承 modelName
      const childSpan = spans.find((s) => s.id === 'child');
      expect(childSpan?.modelName).toBe('gpt-4');
    });
  });

  // info AC-04: setTopicId — 注册 trace 元信息后，后续 span 自动带上 topicId
  it('setTopicId — 注册后新增 span 自动继承 topicId', () => {
    // info 注册 trace-2 → topic-2 的关联（span 自身不携带 topicId）
    service.setTopicId('trace-2', 'topic-2');
    // info 构造不带 topicId 的 span（?? 默认值会填充，故手动构造）
    // info applyTraceMeta 应从 traceMeta 继承 topicId
    const span: SpanEntity = {
      id: 's1',
      traceId: 'trace-2',
      parentId: '',
      name: 'test.span',
      status: 'UNSET',
      kind: 'INTERNAL',
      attributes: {},
      isEnd: true,
      events: [],
      startTime: 0,
      endTime: null,
      links: [],
      modelName: '',
    };
    service.saveEntity(span);
    return service.getSpans('topic-2', 'trace-2').then((spans) => {
      // info 继承 topicId 后能按 topic-2 查询到
      expect(spans).toHaveLength(1);
      expect(spans[0].topicId).toBe('topic-2');
    });
  });

  // info AC-05: setActivated(false) 后 saveEntity 静默不写入
  it('setActivated(false) 后 saveEntity 不写入', () => {
    service.setActivated(false);
    const span = createTestSpan({ id: 's1' });
    service.saveEntity(span);
    expect(service.isActivated()).toBe(false);
    return service.getSpans('topic-1', 'trace-1').then((spans) => {
      expect(spans).toHaveLength(0);
    });
  });

  // info AC-06: isActivated / setActivated 状态读取
  it('isActivated / setActivated 状态正确读取', () => {
    expect(service.isActivated()).toBe(true);
    service.setActivated(false);
    expect(service.isActivated()).toBe(false);
    service.setActivated(true);
    expect(service.isActivated()).toBe(true);
  });

  // info AC-07: clear — 清空内存 span
  it('clear — 清空内存 span', () => {
    service.saveEntity(createTestSpan({ id: 's1', traceId: 't1', topicId: 'topic-1' }));
    service.saveEntity(createTestSpan({ id: 's2', traceId: 't1', topicId: 'topic-1' }));
    return service
      .getSpans('topic-1', 't1')
      .then((spans) => {
        expect(spans).toHaveLength(2);
        // info 清空后再查询应为空（live 部分）
        service.clear();
        return service.getSpans('topic-1', 't1');
      })
      .then((spans) => {
        expect(spans).toHaveLength(0);
      });
  });

  // info AC-08: setActivated(false) 同时清空内存
  it('setActivated(false) 同时清空内存 span', () => {
    service.saveEntity(createTestSpan({ id: 's1', traceId: 't1', topicId: 'topic-1' }));
    service.setActivated(false);
    // info 重新激活后查询应为空（证明停用时已清空）
    service.setActivated(true);
    return service.getSpans('topic-1', 't1').then((spans) => {
      expect(spans).toHaveLength(0);
    });
  });

  // info AC-09: attributes 更新 — Y8 修复延伸后走 mergeAttributes 深合并
  // info 验证：更新 span 的新键与原 span 已有键合并（非整体覆盖）
  it('saveEntity 更新 — attributes 走 mergeAttributes 深合并（Y8 修复延伸）', () => {
    // info 初始 span 带 attributes.a=1
    const initial = createTestSpan({
      id: 's1',
      attributes: { a: 1 },
    });
    service.saveEntity(initial);
    // info 更新 span 带 attributes.b=2（新键），未携带 a
    const updated = createTestSpan({
      id: 's1',
      attributes: { b: 2 },
    });
    service.saveEntity(updated);
    return service.getSpans('topic-1', 'trace-1').then((spans) => {
      expect(spans).toHaveLength(1);
      // info Y8 修复延伸：mergeAttributes 应保留原 a 键 + 合并新 b 键
      expect(spans[0].attributes?.a).toBe(1);
      expect(spans[0].attributes?.b).toBe(2);
    });
  });
});
