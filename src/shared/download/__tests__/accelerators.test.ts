import {
  eventToAccelerator,
  findAcceleratorConflicts,
  formatAccelerator,
  matchesAccelerator,
  normalizeAccelerator,
} from '../accelerators';

/** 构造键盘事件 */
const keyEvent = (
  overrides: Partial<Parameters<typeof eventToAccelerator>[0]> = {},
) => ({
  key: 'n',
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...overrides,
});

describe('下载中心快捷键工具', () => {
  it('归一化快捷键并格式化展示', () => {
    expect(normalizeAccelerator('ctrl+shift+n')).toBe('CmdOrCtrl+Shift+N');
    expect(normalizeAccelerator('CmdOrCtrl+Delete')).toBe(
      'CmdOrCtrl+Delete',
    );
    expect(formatAccelerator('CmdOrCtrl+Shift+P')).toBe('Ctrl+Shift+P');
    expect(formatAccelerator('CmdOrCtrl+Shift+P', 'darwin')).toBe(
      'Cmd+Shift+P',
    );
  });

  it('键盘事件转换与匹配', () => {
    const event = keyEvent({ ctrlKey: true, shiftKey: true });
    expect(eventToAccelerator(event)).toBe('CmdOrCtrl+Shift+N');
    expect(matchesAccelerator(event, 'CmdOrCtrl+Shift+N')).toBe(true);
    expect(matchesAccelerator(event, 'CmdOrCtrl+N')).toBe(false);
  });

  it('区分 Delete 与 Shift+Delete', () => {
    expect(
      matchesAccelerator(keyEvent({ key: 'Delete' }), 'Delete'),
    ).toBe(true);
    expect(
      matchesAccelerator(keyEvent({ key: 'Delete', shiftKey: true }), 'Delete'),
    ).toBe(false);
    expect(
      matchesAccelerator(
        keyEvent({ key: 'Delete', shiftKey: true }),
        'Shift+Delete',
      ),
    ).toBe(true);
  });

  it('检测重复快捷键', () => {
    const conflicts = findAcceleratorConflicts({
      'app.new-task': 'CmdOrCtrl+N',
      'app.downloads': 'CmdOrCtrl+1',
      'task.pause': 'CmdOrCtrl+N',
      'task.resume': null,
    });
    expect(conflicts['app.new-task']).toEqual(['task.pause']);
    expect(conflicts['task.pause']).toEqual(['app.new-task']);
    expect(conflicts['task.resume']).toBeUndefined();
  });
});
