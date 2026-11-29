/**
 * petTodoFormat — 到期展示 / 提醒文案 / 会话级去重收集 / datetime 转换。
 */

import type { PetTodo } from '../../../../../../../../main/utils/petDesktop/petTodosModel';
import { pickDueReminder } from '../../../../../../../../main/utils/petDesktop/petTodosModel';
import {
  buildTodoReminderText,
  collectDueHits,
  formatTodoDue,
  fromDateTimeLocalValue,
  toDateTimeLocalValue,
  todoReminderKey,
} from '../petTodoFormat';

/** 整点小时毫秒 */
const HOUR = 60 * 60 * 1000;
/** 基准当前时刻 */
const NOW = 1_800_000_000_000;

/** 构造待办条目 */
const buildTodo = (patch: Partial<PetTodo>): PetTodo => ({
  id: patch.id ?? 'todo-1',
  title: patch.title ?? '测试待办',
  done: patch.done ?? false,
  createdAt: patch.createdAt ?? 1,
  updatedAt: patch.updatedAt ?? 1,
  ...(patch.dueAt !== undefined ? { dueAt: patch.dueAt } : {}),
  ...(patch.firedTiers !== undefined ? { firedTiers: patch.firedTiers } : {}),
});

describe('formatTodoDue 到期展示', () => {
  test('无期限返回空文案', () => {
    expect(formatTodoDue(undefined, NOW)).toEqual({ text: '', overdue: false });
  });

  test('未到期展示日期与剩余时长，逾期标记 overdue', () => {
    const future = formatTodoDue(NOW + 3 * HOUR, NOW);
    expect(future.overdue).toBe(false);
    expect(future.text).toContain('剩 3 小时');
    const past = formatTodoDue(NOW - 2 * HOUR, NOW);
    expect(past.overdue).toBe(true);
    expect(past.text).toBe('已逾期 2 小时');
  });
});

describe('buildTodoReminderText 提醒文案', () => {
  test('各档位文案可区分且包含标题', () => {
    const todo = buildTodo({ title: '交报告' });
    expect(buildTodoReminderText(todo, '24h')).toBe('待办提醒：交报告，还有一天到期');
    expect(buildTodoReminderText(todo, '5m')).toBe('待办提醒：交报告，还有 5 分钟到期');
    expect(buildTodoReminderText(todo, 'overdue-30m')).toBe('待办提醒：交报告，已经逾期啦');
    expect(buildTodoReminderText(todo, 'overdue-6h')).toBe('待办提醒：交报告，逾期很久了');
  });
});

describe('collectDueHits 本轮命中收集', () => {
  test('已提醒键与持久化档位共同去重，同一待办只出一条', () => {
    const list = [
      buildTodo({ id: 'a', dueAt: NOW + 3 * HOUR }),
      buildTodo({ id: 'b', dueAt: NOW + 3 * HOUR }),
      buildTodo({ id: 'c', dueAt: NOW + 3 * HOUR, firedTiers: ['4h'] }),
    ];
    /** 会话级已提醒 */
    const fired = new Set([todoReminderKey('a', '4h')]);
    const hits = collectDueHits(list, NOW, fired, pickDueReminder);
    expect(hits.map((hit) => `${hit.todo.id}:${hit.tier}`)).toEqual(['b:4h']);
  });

  test('全部过期且已完成不产出命中', () => {
    const hits = collectDueHits(
      [buildTodo({ done: true, dueAt: NOW + HOUR }), buildTodo({ id: 'x' })],
      NOW,
      new Set(),
      pickDueReminder,
    );
    expect(hits).toEqual([]);
  });
});

describe('datetime-local 转换', () => {
  test('时间戳转输入值可逆（分钟精度）', () => {
    const date = new Date(NOW);
    date.setSeconds(0, 0);
    const timestamp = date.getTime();
    expect(toDateTimeLocalValue(timestamp)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(fromDateTimeLocalValue(toDateTimeLocalValue(timestamp))).toBe(timestamp);
  });

  test('空值返回 null，非法串返回 null', () => {
    expect(fromDateTimeLocalValue('')).toBeNull();
    expect(fromDateTimeLocalValue('   ')).toBeNull();
    expect(fromDateTimeLocalValue('not-a-date')).toBeNull();
  });
});
