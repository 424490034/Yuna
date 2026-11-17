// info 设置命令值解析：成功缓存 / in-flight 合并 / 失败退避 / 代次失效 / 安全拒绝
import {
  clearSettingCommandCacheForTests,
  invalidateSettingCommandValue,
  resolveSettingCommandValue,
  SETTING_COMMAND_FAILURE_RETRY_MS,
  SETTING_COMMAND_TIMEOUT_MS,
  type SettingCommandRunner,
} from './settingsCommandValueCore';

// info 构造可控执行器
function createRunner(result: { ok: boolean; stdout: string }) {
  const run = jest.fn(async () => result);
  const runner: SettingCommandRunner = { run };
  return { runner, run };
}

describe('settingsCommandValueCore', () => {
  beforeEach(() => {
    clearSettingCommandCacheForTests();
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('非命令值返回 undefined 且不执行', async () => {
    const { runner, run } = createRunner({ ok: true, stdout: 'x' });
    await expect(resolveSettingCommandValue('literal', { runner })).resolves.toBeUndefined();
    expect(run).not.toHaveBeenCalled();
  });

  it('执行成功返回去空白标准输出并缓存', async () => {
    const { runner, run } = createRunner({ ok: true, stdout: '  secret-value\n' });
    await expect(resolveSettingCommandValue('!op read item', { runner })).resolves.toBe('secret-value');
    await expect(resolveSettingCommandValue('!op read item', { runner })).resolves.toBe('secret-value');
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('并发解析合并为一次执行', async () => {
    let release: (value: { ok: boolean; stdout: string }) => void = () => undefined;
    const pending = new Promise<{ ok: boolean; stdout: string }>((resolve) => {
      release = resolve;
    });
    const run = jest.fn(() => pending);
    const runner: SettingCommandRunner = { run };
    const first = resolveSettingCommandValue('!pass show item', { runner });
    const second = resolveSettingCommandValue('!pass show item', { runner });
    release({ ok: true, stdout: 'value' });
    await expect(first).resolves.toBe('value');
    await expect(second).resolves.toBe('value');
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('执行失败返回 undefined 并进入退避窗口', async () => {
    let current = 1_000;
    const now = () => current;
    const { runner, run } = createRunner({ ok: false, stdout: '' });
    await expect(resolveSettingCommandValue('!op read item', { runner, now })).resolves.toBeUndefined();
    await expect(resolveSettingCommandValue('!op read item', { runner, now })).resolves.toBeUndefined();
    expect(run).toHaveBeenCalledTimes(1);
    current += SETTING_COMMAND_FAILURE_RETRY_MS + 1;
    await expect(resolveSettingCommandValue('!op read item', { runner, now })).resolves.toBeUndefined();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('白名单外命令不执行且返回 undefined', async () => {
    const { runner, run } = createRunner({ ok: true, stdout: 'x' });
    await expect(resolveSettingCommandValue('!rm -rf /', { runner })).resolves.toBeUndefined();
    expect(run).not.toHaveBeenCalled();
  });

  it('白名单命令的破坏性子命令同样不执行', async () => {
    const { runner, run } = createRunner({ ok: true, stdout: 'x' });
    await expect(resolveSettingCommandValue('!aws s3 rm s3://bucket/key', { runner })).resolves.toBeUndefined();
    await expect(resolveSettingCommandValue('!gcloud compute instances delete vm-1', { runner })).resolves.toBeUndefined();
    expect(run).not.toHaveBeenCalled();
  });

  it('白名单命令的只读子命令正常执行', async () => {
    const { runner, run } = createRunner({ ok: true, stdout: 'secret' });
    await expect(resolveSettingCommandValue('!aws secretsmanager get-secret-value', { runner })).resolves.toBe('secret');
    expect(run).toHaveBeenCalledWith(
      { command: 'aws', args: ['secretsmanager', 'get-secret-value'] },
      SETTING_COMMAND_TIMEOUT_MS,
    );
  });

  it('空输出按失败处理', async () => {
    const { runner } = createRunner({ ok: true, stdout: '   ' });
    await expect(resolveSettingCommandValue('!op read item', { runner })).resolves.toBeUndefined();
  });

  it('失效后重新执行命令', async () => {
    const { runner, run } = createRunner({ ok: true, stdout: 'v1' });
    await expect(resolveSettingCommandValue('!op read item', { runner })).resolves.toBe('v1');
    invalidateSettingCommandValue('!op read item');
    await expect(resolveSettingCommandValue('!op read item', { runner })).resolves.toBe('v1');
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('默认超时传递到执行器', async () => {
    const { runner, run } = createRunner({ ok: true, stdout: 'v' });
    await resolveSettingCommandValue('!op read item', { runner });
    expect(run).toHaveBeenCalledWith(
      { command: 'op', args: ['read', 'item'] },
      SETTING_COMMAND_TIMEOUT_MS,
    );
  });
});
