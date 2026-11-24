import {
  canAddTile,
  canRemoveTile,
  getTileContentLevel,
  packDashboardLayout,
  type DashboardTileId,
} from '../constants';
import {
  PRESETS,
  buildPresetLayout,
  matchDashboardPreset,
} from '../presets';

describe('dashboard layout', () => {
  it('按占位返回紧凑、摘要与详细层级', () => {
    expect(getTileContentLevel({ w: 1, h: 1 })).toBe('compact');
    expect(getTileContentLevel({ w: 2, h: 1 })).toBe('summary');
    expect(getTileContentLevel({ w: 2, h: 2 })).toBe('detailed');
    expect(getTileContentLevel({ w: 3, h: 1 })).toBe('detailed');
  });

  it('匹配全部、紧凑与任务优先预设', () => {
    expect(
      matchDashboardPreset(buildPresetLayout('all'), PRESETS.all.visible),
    ).toBe('all');
    expect(
      matchDashboardPreset(
        buildPresetLayout('compact'),
        PRESETS.compact.visible,
      ),
    ).toBe('compact');
    expect(
      matchDashboardPreset(
        buildPresetLayout('taskFocus'),
        PRESETS.taskFocus.visible,
      ),
    ).toBe('taskFocus');
  });

  it('布局变更后不再匹配预设', () => {
    const layout = buildPresetLayout('compact').map((item) =>
      item.i === 'engine' ? { ...item, x: 3, y: 3 } : item,
    );
    expect(matchDashboardPreset(layout, PRESETS.compact.visible)).toBeNull();
  });

  it('至少保留一个可见磁贴', () => {
    const all = PRESETS.all.visible;
    const hidden = all.slice(0, all.length - 1);
    expect(canRemoveTile(hidden, all[all.length - 1])).toBe(false);
    expect(canAddTile(hidden, hidden[0])).toBe(true);
    expect(canRemoveTile([], 'engine')).toBe(true);
  });

  it('默认布局中活动独占整行并保持两行高度', () => {
    const layout = buildPresetLayout('all');
    const find = (id: DashboardTileId) =>
      layout.find((item) => item.i === id);

    expect(find('activity')).toMatchObject({
      x: 0,
      y: 2,
      w: 4,
      h: 2,
      minH: 2,
    });
    expect(find('tasks')).toMatchObject({ x: 0, y: 4, w: 2, h: 1 });
    expect(find('nat')).toMatchObject({ x: 2, y: 4, w: 2, h: 1 });

    const topTileIds: DashboardTileId[] = [
      'engine',
      'speedLimit',
      'speedDown',
      'speedUp',
      'active',
      'transfer',
    ];
    topTileIds.forEach((id) => expect(find(id)?.h).toBe(1));
  });

  it('默认布局紧凑排列后活动整行、任务与 NAT 平分一行', () => {
    const layout = packDashboardLayout(
      buildPresetLayout('all'),
      PRESETS.all.visible,
    );

    expect(layout.find((item) => item.i === 'activity')).toMatchObject({
      w: 4,
      h: 2,
    });
    expect(layout.find((item) => item.i === 'tasks')).toMatchObject({
      w: 2,
      h: 1,
    });
    expect(layout.find((item) => item.i === 'nat')).toMatchObject({
      w: 2,
      h: 1,
    });
  });

  it('紧凑预设包含全部磁贴且任务磁贴为宽磁贴', () => {
    const layout = buildPresetLayout('compact');
    expect(layout).toHaveLength(PRESETS.all.visible.length);
    const tasks = layout.find((item) => item.i === 'tasks');
    expect(tasks).toMatchObject({ w: 2, h: 1 });
  });

  it('紧凑排列不产生重叠', () => {
    const layout = packDashboardLayout(
      buildPresetLayout('compact'),
      PRESETS.compact.visible,
    );
    const occupied = new Set<string>();
    layout.forEach((item) => {
      for (let row = item.y; row < item.y + item.h; row += 1) {
        for (let column = item.x; column < item.x + item.w; column += 1) {
          const key = `${column}:${row}`;
          expect(occupied.has(key)).toBe(false);
          occupied.add(key);
        }
      }
    });
  });

  it('隐藏磁贴后紧凑排列填补空位', () => {
    const hidden: DashboardTileId[] = ['speedDown', 'speedUp'];
    const visible = PRESETS.all.visible.filter((id) => !hidden.includes(id));
    const layout = packDashboardLayout(buildPresetLayout('all'), visible);
    expect(layout.every((item) => !hidden.includes(item.i))).toBe(true);
    expect(layout.some((item) => item.x === 2 && item.y === 0)).toBe(true);
  });
});
