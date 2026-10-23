import {
  ALL_SCOPE_VALUE,
  buildShortcutScopeValue,
  resolveShortcutScopeChange,
} from '../shortcutScope';

it('期望下拉选中全部生效与所有窗口,当处于全部生效状态时', () => {
  expect(
    buildShortcutScopeValue({ all: true, windowIds: [] }, ['id-1', 'id-2']),
  ).toEqual([ALL_SCOPE_VALUE, 'id-1', 'id-2']);
});

it('期望下拉选中指定窗口,当处于指定窗口状态时', () => {
  expect(
    buildShortcutScopeValue({ all: false, windowIds: ['id-2'] }, [
      'id-1',
      'id-2',
    ]),
  ).toEqual(['id-2']);
});

it('期望保持全部生效,当全部生效状态下再次选中全部生效时', () => {
  const state = { all: true, windowIds: [] };

  const result = resolveShortcutScopeChange(state, [
    ALL_SCOPE_VALUE,
    'id-1',
    'id-2',
  ]);

  expect(result).toBe(state);
});

it('期望清空所有窗口,当全部生效状态下取消全部生效时', () => {
  const result = resolveShortcutScopeChange(
    { all: true, windowIds: [] },
    ['id-1', 'id-2'],
  );

  expect(result).toEqual({ all: false, windowIds: [] });
});

it('期望切换为全部生效,当指定窗口状态下选中全部生效时', () => {
  const result = resolveShortcutScopeChange(
    { all: false, windowIds: ['id-1'] },
    [ALL_SCOPE_VALUE, 'id-1'],
  );

  expect(result).toEqual({ all: true, windowIds: [] });
});

it('期望记录指定窗口,当指定窗口状态下选择单个窗口时', () => {
  const result = resolveShortcutScopeChange(
    { all: false, windowIds: [] },
    ['id-2'],
  );

  expect(result).toEqual({ all: false, windowIds: ['id-2'] });
});

it('期望记录多个指定窗口,当指定窗口状态下选择多个窗口时', () => {
  const result = resolveShortcutScopeChange(
    { all: false, windowIds: ['id-1'] },
    ['id-1', 'id-3'],
  );

  expect(result).toEqual({ all: false, windowIds: ['id-1', 'id-3'] });
});

it('期望清空指定窗口,当指定窗口状态下取消所有窗口时', () => {
  const result = resolveShortcutScopeChange(
    { all: false, windowIds: ['id-1'] },
    [],
  );

  expect(result).toEqual({ all: false, windowIds: [] });
});
