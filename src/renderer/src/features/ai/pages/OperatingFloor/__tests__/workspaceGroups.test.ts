// info OperatingFloor 工作区分组纯函数测试：路径治理、折叠判定与线程今日/归档切分
import type { ThreadInfo } from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import {
  GLOBAL_WORKSPACE_PATH,
  isWorkspaceCollapsed,
  isWorkspaceFile,
  normalizeWorkspaceKey,
  resolveWorkspaceThreads,
  selectWorkspacePaths,
  splitThreadsByToday,
  workspaceDisplayName,
  workspaceParent,
} from '../utils/workspaceGroups';

// info 构造线程摘要
function createThread(id: string, isToday: boolean, updatedAt = 1): ThreadInfo {
  return {
    id,
    title: id,
    updatedAt,
    previewCount: 0,
    isToday,
  };
}

describe('workspaceGroups', () => {
  it('归一化工作区键并兼容反斜杠与大小写', () => {
    expect(normalizeWorkspaceKey('  D:\\Code\\Demo  ')).toBe('d:/code/demo');
    expect(normalizeWorkspaceKey('')).toBe('');
  });

  it('解析工作区展示名与父目录', () => {
    expect(workspaceDisplayName('D:\\Code\\Demo')).toBe('Demo');
    expect(workspaceParent('D:\\Code\\Demo')).toBe('D:/Code');
    expect(workspaceParent('Demo')).toBe('');
    expect(workspaceDisplayName(GLOBAL_WORKSPACE_PATH)).toBe('');
  });

  it('识别组合工作区文件身份', () => {
    expect(isWorkspaceFile('D:/Code/demo.yuna-workspace')).toBe(true);
    expect(isWorkspaceFile('D:/Code/demo')).toBe(false);
  });

  it('按顺序去重路径，隐藏项不包含当前工作区', () => {
    const paths = selectWorkspacePaths({
      orderedPaths: ['D:/A', 'd:\\a', 'D:/B', 'D:/C'],
      hiddenPaths: ['D:/B', 'D:/A'],
      currentWorkspace: 'D:/A',
    });

    expect(paths).toEqual(['D:/A', 'D:/C']);
  });

  it('当前工作区不在顺序列表时补到末尾', () => {
    const paths = selectWorkspacePaths({
      orderedPaths: ['D:/A'],
      hiddenPaths: [],
      currentWorkspace: 'D:/C',
    });

    expect(paths).toEqual(['D:/A', 'D:/C']);
  });

  it('折叠判定按归一化键匹配', () => {
    expect(isWorkspaceCollapsed('D:\\Code\\A', ['d:/code/a'])).toBe(true);
    expect(isWorkspaceCollapsed('D:/Code/B', ['d:/code/a'])).toBe(false);
  });

  it('线程按今日/归档切分并保持原始顺序', () => {
    const today1 = createThread('t1', true);
    const archived = createThread('t2', false);
    const today2 = createThread('t3', true);

    expect(splitThreadsByToday([today1, archived, today2])).toEqual({
      todayThreads: [today1, today2],
      archivedThreads: [archived],
    });
  });

  it('当前工作区优先取实时线程，其余工作区取侧栏缓存', () => {
    const live = [createThread('live', true)];
    const cached = [createThread('cached', false)];
    const fallback = [createThread('fallback', true)];

    const current = resolveWorkspaceThreads({
      path: 'D:/Current',
      currentWorkspace: 'd:\\current',
      currentThreads: live,
      sidebarThreadsByPathKey: { 'd:/current': cached },
      getCachedThreads: () => fallback,
    });
    expect(current).toBe(live);

    const history = resolveWorkspaceThreads({
      path: 'D:/Old',
      currentWorkspace: 'D:/Current',
      currentThreads: live,
      sidebarThreadsByPathKey: { 'd:/old': cached },
      getCachedThreads: () => fallback,
    });
    expect(history).toBe(cached);

    const missing = resolveWorkspaceThreads({
      path: 'D:/Missing',
      currentWorkspace: 'D:/Current',
      currentThreads: live,
      sidebarThreadsByPathKey: {},
      getCachedThreads: () => fallback,
    });
    expect(missing).toBe(fallback);
  });

  it('无工作区时全局线程归属当前分组', () => {
    const live = [createThread('global', true)];
    const rows = resolveWorkspaceThreads({
      path: GLOBAL_WORKSPACE_PATH,
      currentWorkspace: null,
      currentThreads: live,
      sidebarThreadsByPathKey: {},
      getCachedThreads: () => [],
    });

    expect(rows).toBe(live);
  });
});
