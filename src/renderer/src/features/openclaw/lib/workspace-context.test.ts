import {
  normalizeWorkspacePath,
  isDefaultWorkspacePath,
  formatWorkspacePath,
  getWorkspaceDisplayLabel,
  resolveEffectiveWorkspace,
  getSessionWorkspaceForGrouping,
  DEFAULT_WORKSPACE_CWD,
} from './workspace-context';

describe('normalizeWorkspacePath', () => {
  it('去除末尾路径分隔符', () => {
    expect(normalizeWorkspacePath('~/workspace/')).toBe('~/workspace');
  });

  it('去除末尾多个路径分隔符', () => {
    expect(normalizeWorkspacePath('~/workspace///')).toBe('~/workspace');
  });

  it('根路径返回 /', () => {
    expect(normalizeWorkspacePath('/')).toBe('/');
  });

  it('连续的 / 和 \\ 返回 /', () => {
    expect(normalizeWorkspacePath('\\/\\/')).toBe('/');
  });

  it('Windows 盘符根路径', () => {
    expect(normalizeWorkspacePath('C:\\')).toBe('C:\\');
    expect(normalizeWorkspacePath('D:\\')).toBe('D:\\');
    expect(normalizeWorkspacePath('C://')).toBe('C:/');
  });

  it('null 返回 null', () => {
    expect(normalizeWorkspacePath(null)).toBeNull();
  });

  it('undefined 返回 null', () => {
    expect(normalizeWorkspacePath(undefined)).toBeNull();
  });

  it('空字符串返回 null', () => {
    expect(normalizeWorkspacePath('')).toBeNull();
  });

  it('空白字符串返回 null', () => {
    expect(normalizeWorkspacePath('  ')).toBeNull();
  });

  it('保留 Windows 盘符路径', () => {
    expect(normalizeWorkspacePath('C:\\Users\\test\\')).toBe('C:\\Users\\test');
  });

  it('保留 Unix 路径不变', () => {
    expect(normalizeWorkspacePath('/home/user/workspace')).toBe('/home/user/workspace');
  });
});

describe('isDefaultWorkspacePath', () => {
  it('检测默认工作空间路径', () => {
    expect(isDefaultWorkspacePath(DEFAULT_WORKSPACE_CWD)).toBe(true);
  });

  it('检测 Posix 用户路径', () => {
    expect(isDefaultWorkspacePath('/home/user/.openclaw/workspace')).toBe(true);
  });

  it('检测 macOS 用户路径', () => {
    expect(isDefaultWorkspacePath('/Users/user/.openclaw/workspace')).toBe(true);
  });

  it('带末尾分隔符仍能检测', () => {
    expect(isDefaultWorkspacePath('~/.openclaw/workspace/')).toBe(true);
  });

  it('Windows 用户路径', () => {
    expect(isDefaultWorkspacePath('C:\\Users\\user\\.openclaw\\workspace')).toBe(true);
  });

  it('非默认路径返回 false', () => {
    expect(isDefaultWorkspacePath('/some/other/path')).toBe(false);
  });

  it('null 返回 false', () => {
    expect(isDefaultWorkspacePath(null)).toBe(false);
  });

  it('undefined 返回 false', () => {
    expect(isDefaultWorkspacePath(undefined)).toBe(false);
  });

  it('空字符串返回 false', () => {
    expect(isDefaultWorkspacePath('')).toBe(false);
  });
});

describe('formatWorkspacePath', () => {
  it('将 /home/user 路径格式化为 ~/workspace', () => {
    const result = formatWorkspacePath('/home/user/workspace');
    expect(result).toBe('~/workspace');
  });

  it('将 /Users/user 路径格式化为 ~/workspace', () => {
    const result = formatWorkspacePath('/Users/user/workspace');
    expect(result).toBe('~/workspace');
  });

  it('将 Windows 用户路径格式化为 ~/workspace', () => {
    const result = formatWorkspacePath('C:\\Users\\user\\workspace');
    expect(result).toBe('~/workspace');
  });

  it('非用户路径保持原样', () => {
    const result = formatWorkspacePath('/opt/projects/my-app');
    expect(result).toBe('/opt/projects/my-app');
  });

  it('空字符串返回空字符串', () => {
    expect(formatWorkspacePath('')).toBe('');
  });

  it('null/undefined 返回空字符串', () => {
    expect(formatWorkspacePath(null as unknown as string)).toBe('');
    expect(formatWorkspacePath(undefined as unknown as string)).toBe('');
  });
});

describe('getWorkspaceDisplayLabel', () => {
  const defaultLabel = '默认工作空间';

  it('默认工作空间返回 defaultLabel', () => {
    expect(getWorkspaceDisplayLabel(DEFAULT_WORKSPACE_CWD, defaultLabel)).toBe(defaultLabel);
  });

  it('用户路径返回默认标签', () => {
    expect(getWorkspaceDisplayLabel('/home/user/.openclaw/workspace', defaultLabel)).toBe(defaultLabel);
  });

  it('自定义标签优先返回', () => {
    const labels = { '/home/user/projects': '我的项目' };
    expect(getWorkspaceDisplayLabel('/home/user/projects', defaultLabel, labels)).toBe('我的项目');
  });

  it('无自定义标签时返回 basename 标签', () => {
    const result = getWorkspaceDisplayLabel('/home/user/projects', defaultLabel);
    expect(result).toBe('projects');
  });

  it('空标签值忽略', () => {
    const labels = { '/home/user/projects': '  ' };
    const result = getWorkspaceDisplayLabel('/home/user/projects', defaultLabel, labels);
    expect(result).toBe('projects');
  });

  it('null/undefined 工作空间使用默认路径', () => {
    expect(getWorkspaceDisplayLabel(null, defaultLabel)).toBe(defaultLabel);
    expect(getWorkspaceDisplayLabel(undefined, defaultLabel)).toBe(defaultLabel);
  });

  it('空字符串工作空间使用默认路径', () => {
    expect(getWorkspaceDisplayLabel('', defaultLabel)).toBe(defaultLabel);
  });
});

describe('resolveEffectiveWorkspace', () => {
  const _defaultLabel = '默认工作空间';

  it('会话工作空间优先', () => {
    const result = resolveEffectiveWorkspace({
      session: { workspacePath: '/session/path' },
    });
    expect(result).toEqual({ cwd: '/session/path', source: 'session', readOnly: true });
  });

  it('无会话时使用全局工作空间', () => {
    const result = resolveEffectiveWorkspace({
      globalWorkspace: '/global/path',
    });
    expect(result).toEqual({ cwd: '/global/path', source: 'global', readOnly: false });
  });

  it('无会话和全局时使用默认工作空间', () => {
    const result = resolveEffectiveWorkspace({});
    expect(result).toEqual({
      cwd: DEFAULT_WORKSPACE_CWD,
      source: 'default',
      readOnly: false,
    });
  });

  it('会话 createdLocally 时使用全局或默认', () => {
    const result = resolveEffectiveWorkspace({
      session: { createdLocally: true },
      globalWorkspace: '/global/path',
    });
    expect(result).toEqual({ cwd: '/global/path', source: 'global', readOnly: false });
  });

  it('会话 createdLocally 且无全局时使用默认', () => {
    const result = resolveEffectiveWorkspace({
      session: { createdLocally: true },
    });
    expect(result).toEqual({
      cwd: DEFAULT_WORKSPACE_CWD,
      source: 'default',
      readOnly: false,
    });
  });

  it('会话有 workspacePath 但 createdLocally 时优先级高', () => {
    const result = resolveEffectiveWorkspace({
      session: { workspacePath: '/session/path', createdLocally: true },
      globalWorkspace: '/global/path',
    });
    expect(result).toEqual({ cwd: '/session/path', source: 'session', readOnly: true });
  });

  it('会话无 workspacePath 且未 createdLocally 时使用默认', () => {
    const result = resolveEffectiveWorkspace({
      session: { key: 'some-key' },
      globalWorkspace: '/global/path',
    });
    expect(result).toEqual({ cwd: DEFAULT_WORKSPACE_CWD, source: 'default', readOnly: true });
  });
});

describe('getSessionWorkspaceForGrouping', () => {
  it('会话有 workspacePath 时返回该路径', () => {
    const result = getSessionWorkspaceForGrouping({ workspacePath: '/session/path' });
    expect(result).toBe('/session/path');
  });

  it('会话 createdLocally 且无 workspacePath 时返回全局', () => {
    const result = getSessionWorkspaceForGrouping({ createdLocally: true }, '/global/path');
    expect(result).toBe('/global/path');
  });

  it('会话 createdLocally 且无全局时返回默认', () => {
    const result = getSessionWorkspaceForGrouping({ createdLocally: true });
    expect(result).toBe(DEFAULT_WORKSPACE_CWD);
  });

  it('会话未 createdLocally 且无 workspacePath 时返回默认', () => {
    const result = getSessionWorkspaceForGrouping({ key: 'some-key' });
    expect(result).toBe(DEFAULT_WORKSPACE_CWD);
  });
});