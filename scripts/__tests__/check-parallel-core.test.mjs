import assert from 'node:assert/strict';
import test from 'node:test';
import {
  FAST_TASKS,
  FULL_TASKS,
  MAX_DEFAULT_CONCURRENCY,
  PUSH_TASKS,
  budgetedParallel,
  resolveConcurrency,
  resolveMemoryAwareConcurrency,
} from '../lib/check-parallel-core.mjs';

test('FULL_TASKS 类型检查走串行单元，不并行拉起两个 tsgo', () => {
  assert.ok(FULL_TASKS.includes('typecheck:serial'));
  assert.equal(FULL_TASKS.includes('typecheck'), false);
  assert.ok(PUSH_TASKS.includes('typecheck:serial'));
  assert.ok(FAST_TASKS.includes('lint:changed'));
});

test('budgetedParallel 默认并发封顶，不随 CPU 核数无限放大', () => {
  assert.equal(budgetedParallel(5, 32), MAX_DEFAULT_CONCURRENCY);
  assert.equal(budgetedParallel(5, 1), 1);
  assert.equal(budgetedParallel(1, 8), 1);
});

test('显式并发不被内存护栏改写', () => {
  const decision = resolveMemoryAwareConcurrency({ requested: 'all', taskCount: 5, cores: 8, freeMemBytes: 1024 ** 3 });
  assert.equal(decision.concurrency, 5);
  assert.equal(decision.degraded, false);
});

test('可用内存充足时按默认并发上限执行', () => {
  const decision = resolveMemoryAwareConcurrency({ taskCount: 5, cores: 8, freeMemBytes: 16 * 1024 ** 3 });
  assert.equal(decision.concurrency, MAX_DEFAULT_CONCURRENCY);
  assert.equal(decision.degraded, false);
});

test('可用内存紧张时自动降为 1 路并给出原因', () => {
  const decision = resolveMemoryAwareConcurrency({ taskCount: 5, cores: 8, freeMemBytes: 3 * 1024 ** 3 });
  assert.equal(decision.concurrency, 1);
  assert.equal(decision.degraded, true);
  assert.match(decision.reason, /可用内存/);
});

test('无法获取可用内存时保持默认并发', () => {
  const decision = resolveMemoryAwareConcurrency({ taskCount: 5, cores: 8, freeMemBytes: null });
  assert.equal(decision.concurrency, MAX_DEFAULT_CONCURRENCY);
  assert.equal(decision.degraded, false);
});

test('resolveConcurrency 仍对非法值抛错', () => {
  assert.throws(() => resolveConcurrency('abc', 3, 8), /非法并发值/);
});
