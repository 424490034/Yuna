// info SyncMetrics 指标采集器测试
// info 测试操作计数、快照、重置、装饰器

import { SyncMetricsCollector } from '../metrics';

describe('SyncMetrics', () => {
  // info 每次测试前创建新实例
  let collector: SyncMetricsCollector;

  beforeEach(() => {
    collector = new SyncMetricsCollector();
  });

  describe('recordSuccess / recordError', () => {
    // info 测试记录成功操作
    it('应该正确记录成功操作', () => {
      const startTime = collector.recordStart('draft:save');
      collector.recordSuccess('draft:save', startTime);

      const snapshot = collector.getSnapshot();
      expect(snapshot.operations['draft:save']).toBeDefined();
      expect(snapshot.operations['draft:save'].count).toBe(1);
      expect(snapshot.operations['draft:save'].successCount).toBe(1);
      expect(snapshot.operations['draft:save'].errorCount).toBe(0);
    });

    // info 测试记录失败操作
    it('应该正确记录失败操作', () => {
      const startTime = collector.recordStart('draft:save');
      collector.recordError('draft:save', startTime);

      const snapshot = collector.getSnapshot();
      expect(snapshot.operations['draft:save'].count).toBe(1);
      expect(snapshot.operations['draft:save'].successCount).toBe(0);
      expect(snapshot.operations['draft:save'].errorCount).toBe(1);
    });

    // info 测试多次操作累计
    it('应该正确累计多次操作', () => {
      for (let i = 0; i < 5; i++) {
        const start = collector.recordStart('draft:save');
        collector.recordSuccess('draft:save', start);
      }

      for (let i = 0; i < 3; i++) {
        const start = collector.recordStart('draft:save');
        collector.recordError('draft:save', start);
      }

      const snapshot = collector.getSnapshot();
      expect(snapshot.operations['draft:save'].count).toBe(8);
      expect(snapshot.operations['draft:save'].successCount).toBe(5);
      expect(snapshot.operations['draft:save'].errorCount).toBe(3);
    });
  });

  describe('getSnapshot', () => {
    // info 测试快照汇总
    it('应该正确计算汇总指标', () => {
      collector.recordSuccess('draft:save', collector.recordStart('draft:save'));
      collector.recordSuccess('draft:save', collector.recordStart('draft:save'));
      collector.recordError('draft:load', collector.recordStart('draft:load'));

      const snapshot = collector.getSnapshot();
      expect(snapshot.summary.totalOperations).toBe(3);
      expect(snapshot.summary.totalSuccess).toBe(2);
      expect(snapshot.summary.totalError).toBe(1);
      expect(snapshot.summary.successRate).toBeCloseTo(2 / 3, 2);
      expect(snapshot.summary.avgLatency).toBeGreaterThanOrEqual(0);
    });

    // info 测试空指标快照
    it('空指标时应该返回正确的快照', () => {
      const snapshot = collector.getSnapshot();
      expect(snapshot.summary.totalOperations).toBe(0);
      expect(snapshot.summary.successRate).toBe(1);
      expect(snapshot.summary.avgLatency).toBe(0);
    });
  });

  describe('getOperationMetrics', () => {
    // info 测试获取特定操作指标
    it('应该返回特定操作的指标', () => {
      collector.recordSuccess('draft:save', collector.recordStart('draft:save'));
      collector.recordSuccess('quickPhrase:create', collector.recordStart('quickPhrase:create'));

      const draftMetrics = collector.getOperationMetrics('draft:save');
      expect(draftMetrics).toBeDefined();
      expect(draftMetrics!.count).toBe(1);

      const phraseMetrics = collector.getOperationMetrics('quickPhrase:create');
      expect(phraseMetrics).toBeDefined();
      expect(phraseMetrics!.count).toBe(1);
    });

    // info 测试不存在的操作返回 null
    it('不存在的操作应该返回 null', () => {
      const metrics = collector.getOperationMetrics('nonexistent');
      expect(metrics).toBeNull();
    });
  });

  describe('reset', () => {
    // info 测试重置
    it('应该重置所有指标', () => {
      collector.recordSuccess('draft:save', collector.recordStart('draft:save'));
      collector.reset();

      const snapshot = collector.getSnapshot();
      expect(snapshot.summary.totalOperations).toBe(0);
    });
  });

  describe('duration tracking', () => {
    // info 测试耗时追踪
    it('应该正确追踪最小和最大耗时', () => {
      const metrics = collector.getOperationMetrics('draft:save');
      // info 空指标时返回 null
      expect(metrics).toBeNull();

      collector.recordSuccess('draft:save', collector.recordStart('draft:save'));
      const snapshot = collector.getSnapshot();
      const op = snapshot.operations['draft:save'];
      expect(op.minDuration).toBeLessThanOrEqual(op.maxDuration);
      expect(op.totalDuration).toBeGreaterThanOrEqual(0);
    });
  });
});