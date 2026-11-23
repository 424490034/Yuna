/**
 * terminalProfileStore 测试 — 主进程侧 profile 注册表（agent terminal 工具数据源）
 *
 * 覆盖：settingsSync 落库形状校验 / list_profiles 合并内置与用户 profile /
 * 按名称与 id 解析 / exec 仅限 SSH 且拒绝预置远端命令 / SSH 参数构建（端口/身份文件/远端命令包装）
 */

// info mock 内置 profile 枚举（避免依赖真实磁盘 shell 探测，注入固定双 profile）
jest.mock('../terminalBuiltinProfiles', () => ({
  __esModule: true,
  listBuiltinTerminalProfiles: jest.fn(async () => [
    {
      id: 'builtin:system-default',
      builtinKey: 'systemDefault',
      name: 'System default',
      group: '',
      icon: '',
      color: '#000000',
      disableDynamicTitle: false,
      behaviorOnSessionEnd: 'auto' as const,
      clearServiceMessagesOnConnect: false,
      terminalColorSchemeId: '',
      loginScripts: [],
      inputBackspace: 'backspace' as const,
      kind: 'local' as const,
      shell: '',
      args: '',
      sshHost: '',
      sshPort: 22,
      sshUser: '',
      sshIdentityFile: '',
      sshIdentityFiles: [],
      sshAuthMode: 'auto' as const,
      sshProxyCommand: '',
      sshJumpHost: '',
      sshRemoteCommand: '',
      sshExtraArgs: '',
      sshKeepAliveInterval: 0,
      sshKeepAliveCountMax: 3,
      sshReadyTimeout: 20000,
      sshSkipBanner: false,
      sshForwardedPorts: [],
      sshAlgorithms: { cipher: [], kex: [], hmac: [], serverHostKey: [], compression: [] },
      cwd: '',
      env: '',
    },
    {
      ...({} as Record<string, never>),
      id: 'builtin:ssh-template',
      builtinKey: 'sshConnection',
      name: 'SSH connection',
      kind: 'ssh' as const,
      sshUser: 'root',
      sshPort: 22,
      sshHost: '',
      sshIdentityFile: '',
      sshIdentityFiles: [],
      sshAuthMode: 'auto' as const,
      sshProxyCommand: '',
      sshJumpHost: '',
      sshRemoteCommand: '',
      sshExtraArgs: '',
      sshKeepAliveInterval: 0,
      sshKeepAliveCountMax: 3,
      sshReadyTimeout: 20000,
      sshSkipBanner: false,
      sshForwardedPorts: [],
      sshAlgorithms: { cipher: [], kex: [], hmac: [], serverHostKey: [], compression: [] },
      group: '',
      icon: '',
      color: '#000000',
      disableDynamicTitle: false,
      behaviorOnSessionEnd: 'auto' as const,
      clearServiceMessagesOnConnect: false,
      terminalColorSchemeId: '',
      loginScripts: [],
      inputBackspace: 'backspace' as const,
      shell: '',
      args: '',
      cwd: '',
      env: '',
    },
  ]),
}));

// info mock 密钥库：仅 'profile-with-secret' 持有存储密码
jest.mock('../terminalProfileSecrets', () => ({
  __esModule: true,
  hasTerminalProfilePassword: (id: string) => id === 'profile-with-secret',
  getTerminalProfilePassword: (id: string) => (id === 'profile-with-secret' ? 's3cret' : null),
}));

import {
  listTerminalToolProfiles,
  resolveTerminalToolCreateOpts,
  resolveTerminalToolExecCreateOpts,
  syncTerminalSettings,
} from '../terminalProfileStore';

const baseProfile = {
  group: '',
  icon: '',
  color: '#000000',
  disableDynamicTitle: false,
  behaviorOnSessionEnd: 'auto' as const,
  clearServiceMessagesOnConnect: false,
  terminalColorSchemeId: '',
  loginScripts: [],
  inputBackspace: 'backspace' as const,
  shell: '',
  args: '',
  sshHost: '',
  sshPort: 22,
  sshUser: '',
  sshIdentityFile: '',
  sshIdentityFiles: [],
  sshAuthMode: 'auto' as const,
  sshProxyCommand: '',
  sshJumpHost: '',
  sshRemoteCommand: '',
  sshExtraArgs: '',
  sshKeepAliveInterval: 0,
  sshKeepAliveCountMax: 3,
  sshReadyTimeout: 20000,
  sshSkipBanner: false,
  sshForwardedPorts: [],
  sshAlgorithms: { cipher: [], kex: [], hmac: [], serverHostKey: [], compression: [] },
  cwd: '',
  env: '',
};

describe('terminalProfileStore', () => {
  it('rejects settings without profiles array on sync', () => {
    expect(syncTerminalSettings(null)).toEqual({ profileCount: 0 });
    expect(syncTerminalSettings({ profiles: 'bad' })).toEqual({ profileCount: 0 });
  });

  it('merges user profiles with builtin profiles and marks source/default', async () => {
    syncTerminalSettings({
      profiles: [
        { ...baseProfile, id: 'profile-1', name: 'Dev Box', kind: 'local', shell: 'pwsh.exe' },
      ],
      defaultProfileId: 'profile-1',
    });
    const profiles = await listTerminalToolProfiles();
    const user = profiles.find((p) => p.id === 'profile-1');
    const builtin = profiles.find((p) => p.id === 'builtin:system-default');
    expect(user?.source).toBe('user');
    expect(user?.defaultProfile).toBe(true);
    expect(user?.target).toBe('pwsh.exe');
    expect(builtin?.source).toBe('builtin');
    expect(builtin?.defaultProfile).toBe(false);
  });

  it('resolves profiles by exact name and by id', async () => {
    syncTerminalSettings({
      profiles: [
        { ...baseProfile, id: 'profile-1', name: 'Dev Box', kind: 'local', shell: 'pwsh.exe' },
      ],
      defaultProfileId: 'profile-1',
    });
    const byName = await resolveTerminalToolCreateOpts('dev box');
    expect(byName?.profile.id).toBe('profile-1');
    const byId = await resolveTerminalToolCreateOpts('profile-1');
    expect(byId?.profile.id).toBe('profile-1');
    const missing = await resolveTerminalToolCreateOpts('no-such-profile');
    expect(missing).toBeNull();
  });

  it('falls back to default profile when needle is empty', async () => {
    syncTerminalSettings({
      profiles: [
        { ...baseProfile, id: 'profile-1', name: 'Dev Box', kind: 'local', shell: 'pwsh.exe' },
      ],
      defaultProfileId: 'profile-1',
    });
    const resolved = await resolveTerminalToolCreateOpts('');
    expect(resolved?.profile.id).toBe('profile-1');
  });

  it('rejects exec for local profiles with guidance', async () => {
    syncTerminalSettings({
      profiles: [
        { ...baseProfile, id: 'profile-1', name: 'Dev Box', kind: 'local', shell: 'pwsh.exe' },
      ],
      defaultProfileId: 'profile-1',
    });
    const resolved = await resolveTerminalToolExecCreateOpts('profile-1', 'ls');
    expect(resolved).not.toBeNull();
    expect('error' in (resolved as { error: string })).toBe(true);
  });

  it('builds ssh exec args with port, identity and wrapped remote command', async () => {
    syncTerminalSettings({
      profiles: [
        {
          ...baseProfile,
          id: 'ssh-1',
          name: 'Prod',
          kind: 'ssh',
          sshHost: 'example.com',
          sshUser: 'deploy',
          sshPort: 2222,
          sshIdentityFile: '~/.ssh/id_ed25519',
        },
      ],
      defaultProfileId: 'ssh-1',
    });
    const resolved = await resolveTerminalToolExecCreateOpts('ssh-1', 'uname -a');
    expect(resolved).not.toBeNull();
    if (resolved && !('error' in resolved)) {
      expect(resolved.createOpts.shell).toBe(process.platform === 'win32' ? 'ssh.exe' : 'ssh');
      // info 末参为 sh -lc 包装的远端命令（POSIX 单引号转义）
      const args = resolved.createOpts.args;
      expect(args).toEqual(
        expect.arrayContaining([
          '-tt',
          '-i',
          '~/.ssh/id_ed25519',
          '-p',
          '2222',
          'deploy@example.com',
        ]),
      );
      expect(args?.at(-1)).toBe(`sh -lc 'uname -a'`);
      // info Unix 默认 ControlMaster；Windows OpenSSH 不支持多路复用则降级
      if (process.platform === 'win32') {
        expect(args).not.toContain('ControlMaster=auto');
      } else {
        expect(args).toContain('ControlMaster=auto');
      }
      expect(resolved.profile.kind).toBe('ssh');
    }
  });

  it('injects stored password autofill for ssh create opts', async () => {
    syncTerminalSettings({
      profiles: [
        {
          ...baseProfile,
          id: 'profile-with-secret',
          name: 'Secret Box',
          kind: 'ssh',
          sshHost: 'example.com',
          sshUser: 'deploy',
        },
      ],
      defaultProfileId: 'profile-with-secret',
    });
    const resolved = await resolveTerminalToolCreateOpts('profile-with-secret');
    expect(resolved?.createOpts.passwordAutofill).toBe('s3cret');
  });
});
