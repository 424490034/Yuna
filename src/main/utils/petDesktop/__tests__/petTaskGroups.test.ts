import {
  buildPetTaskGroups,
  decodeWorkspaceRoot,
  TEMP_WORKSPACE_NAME,
  UNTITLED_THREAD_TITLE,
} from '../petTaskGroups';
import type { PetTaskRunningInput, PetTaskThreadInput } from '../petTaskGroups';

/** 构造线程输入（默认值便于用例聚焦差异字段） */
const thread = (
  overrides: Partial<PetTaskThreadInput> & Pick<PetTaskThreadInput, 'id'>,
): PetTaskThreadInput => ({
  title: `会话-${overrides.id}`,
  workspaceRoot: 'folder:D:/code/demo',
  updatedAt: 1000,
  ...overrides,
});

describe('decodeWorkspaceRoot', () => {
  test('folder 身份键解出路径与目录名（Windows 与 POSIX 分隔符）', () => {
    expect(decodeWorkspaceRoot('folder:d:/code/yuan-platform')).toEqual({
      path: 'd:/code/yuan-platform',
      name: 'yuan-platform',
    });
    expect(decodeWorkspaceRoot('folder:/home/dev/project')).toEqual({
      path: '/home/dev/project',
      name: 'project',
    });
  });

  test('尾部斜杠归一移除', () => {
    expect(decodeWorkspaceRoot('folder:d:/code/demo/').name).toBe('demo');
  });

  test('untitled/file 身份键归入临时会话', () => {
    expect(decodeWorkspaceRoot('untitled:abc')).toEqual({
      path: 'abc',
      name: TEMP_WORKSPACE_NAME,
    });
    expect(decodeWorkspaceRoot('file:d:/tmp/notes.md').name).toBe(TEMP_WORKSPACE_NAME);
  });

  test('空根归入临时会话', () => {
    expect(decodeWorkspaceRoot(null)).toEqual({ path: null, name: TEMP_WORKSPACE_NAME });
    expect(decodeWorkspaceRoot('')).toEqual({ path: null, name: TEMP_WORKSPACE_NAME });
  });
});

describe('buildPetTaskGroups', () => {
  test('按工作区分组并保留最新更新时间', () => {
    const groups = buildPetTaskGroups(
      [
        thread({ id: 'a', workspaceRoot: 'folder:d:/code/alpha', updatedAt: 3000 }),
        thread({ id: 'b', workspaceRoot: 'folder:d:/code/beta', updatedAt: 5000 }),
        thread({ id: 'c', workspaceRoot: 'folder:d:/code/alpha', updatedAt: 4000 }),
      ],
      [],
    );

    expect(groups.map((g) => g.name)).toEqual(['beta', 'alpha']);
    const alpha = groups.find((g) => g.name === 'alpha');
    expect(alpha?.latestUpdatedAt).toBe(4000);
    expect(alpha?.threads.map((t) => t.id)).toEqual(['c', 'a']);
  });

  test('空工作区根归入临时会话分组', () => {
    const groups = buildPetTaskGroups(
      [
        thread({ id: 'x', workspaceRoot: null, updatedAt: 2000 }),
        thread({ id: 'y', workspaceRoot: '   ', updatedAt: 1000 }),
      ],
      [],
    );

    expect(groups).toHaveLength(1);
    expect(groups[0].root).toBeNull();
    expect(groups[0].name).toBe(TEMP_WORKSPACE_NAME);
    expect(groups[0].threads.map((t) => t.id)).toEqual(['x', 'y']);
  });

  test('运行态标记携带开始时间，并排在同组最前', () => {
    const running: PetTaskRunningInput[] = [{ threadId: 'b', startedAt: 9000 }];
    const groups = buildPetTaskGroups(
      [
        thread({ id: 'a', updatedAt: 8000 }),
        thread({ id: 'b', updatedAt: 1000 }),
        thread({ id: 'c', updatedAt: 7000 }),
      ],
      running,
    );

    const rows = groups[0].threads;
    expect(rows.map((t) => t.id)).toEqual(['b', 'a', 'c']);
    expect(rows[0]).toMatchObject({ running: true, startedAt: 9000 });
    expect(rows[1]).toMatchObject({ running: false, startedAt: null });
  });

  test('标题去空白，空标题回退未命名会话', () => {
    const groups = buildPetTaskGroups(
      [
        thread({ id: 'a', title: '  真实标题  ' }),
        thread({ id: 'b', title: '   ' }),
      ],
      [],
    );

    const titles = groups[0].threads.map((t) => t.title);
    expect(titles).toContain('真实标题');
    expect(titles).toContain(UNTITLED_THREAD_TITLE);
  });

  test('含运行中轮次的分组优先于更新时间更新的分组', () => {
    const groups = buildPetTaskGroups(
      [
        thread({ id: 'old-running', workspaceRoot: 'folder:d:/code/old', updatedAt: 1000 }),
        thread({ id: 'new-idle', workspaceRoot: 'folder:d:/code/new', updatedAt: 9000 }),
      ],
      [{ threadId: 'old-running', startedAt: 9500 }],
    );

    expect(groups.map((g) => g.name)).toEqual(['old', 'new']);
  });

  test('空线程列表返回空分组', () => {
    expect(buildPetTaskGroups([], [])).toEqual([]);
  });
});
