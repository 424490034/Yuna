/**
 * 七期门禁调度测试 — 默认只读可用、受控动作拦截、显式设置注入与未知输入。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { DEFAULT_CAPABILITY_SETTINGS } from '../../../../../../../shared/ide/capabilitySettings';
import { DEFAULT_PHASE7_CAPABILITY_SETTINGS } from '../../../../../../../shared/ide/capabilityPhase7Settings';
import { readCapabilitySettings } from '../../../../../aiRuntime/ide/settings/capabilitySettingsCore';
import { dispatchPhase7RuntimeWithGate } from '../gatedDispatch';
import { PHASE7_RUNTIME_DOMAINS } from '../types';

jest.mock('../../../../../aiRuntime/ide/settings/capabilitySettingsCore', () => ({
  readCapabilitySettings: jest.fn(),
}));

/** 被模拟的能力设置读取器 */
const mockedReadCapabilitySettings = readCapabilitySettings as jest.MockedFunction<
  typeof readCapabilitySettings
>;

/** 临时工作区目录 */
let workspaceRoot = '';

beforeAll(() => {
  workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'phase7-gate-'));
  fs.writeFileSync(path.join(workspaceRoot, 'hello-world.txt'), 'hello', 'utf8');
});

afterAll(() => {
  fs.rmSync(workspaceRoot, { recursive: true, force: true });
});

beforeEach(() => {
  mockedReadCapabilitySettings.mockReset();
  mockedReadCapabilitySettings.mockReturnValue({
    ...DEFAULT_CAPABILITY_SETTINGS,
    phase7: DEFAULT_PHASE7_CAPABILITY_SETTINGS,
  });
});

describe('七期门禁调度默认关闭', () => {
  it.each(PHASE7_RUNTIME_DOMAINS)('%s 的 status 默认保持可用', async (domain) => {
    /** 状态响应 */
    const response = await dispatchPhase7RuntimeWithGate({ domain, action: 'status' });
    expect(response.ok).toBe(true);
  });

  it('默认拒绝 Eval 运行并返回 disabled', async () => {
    /** 运行响应 */
    const response = await dispatchPhase7RuntimeWithGate({
      domain: 'eval',
      action: 'run',
      payload: { code: '1 + 1' },
    });
    expect(response).toMatchObject({ ok: false, code: 'disabled' });
  });

  it('默认拒绝预测启动与 OVNFS 写入', async () => {
    /** 预测响应 */
    const predictResponse = await dispatchPhase7RuntimeWithGate({
      domain: 'predict',
      action: 'start',
      payload: { enabled: true },
    });
    expect(predictResponse).toMatchObject({ ok: false, code: 'disabled' });

    /** OVNFS 响应 */
    const ovnfsResponse = await dispatchPhase7RuntimeWithGate({
      domain: 'ovnfs',
      action: 'write',
      payload: { taskId: 'gate-1', relativePath: 'a.txt', content: 'x' },
    });
    expect(ovnfsResponse).toMatchObject({ ok: false, code: 'disabled' });
  });

  it('未知域与未知动作保持原有拒绝码', async () => {
    /** 未知域响应 */
    const unknownDomain = await dispatchPhase7RuntimeWithGate({
      domain: 'nope',
      action: 'status',
    });
    expect(unknownDomain).toMatchObject({ ok: false, code: 'unknown-domain' });

    /** 未知动作响应 */
    const unknownAction = await dispatchPhase7RuntimeWithGate({
      domain: 'eval',
      action: 'not-exists',
    });
    expect(unknownAction).toMatchObject({ ok: false, code: 'unknown-action' });
  });
});

describe('七期门禁调度显式设置注入', () => {
  it('注入启用 Spotlight 后放行查询', async () => {
    /** 查询响应 */
    const response = await dispatchPhase7RuntimeWithGate(
      {
        domain: 'spotlight',
        action: 'query',
        payload: {
          root: workspaceRoot,
          query: 'hello',
          policy: { enabled: true },
        },
      },
      { settings: { spotlight: { enabled: true } } },
    );
    expect(response.ok).toBe(true);
    if (response.ok) {
      /** 查询数据 */
      const data = response.data as Record<string, unknown>;
      expect(data.reason).toBe('ok');
    }
  });

  it('注入设置时不再读取既有能力设置', async () => {
    /** 查询响应 */
    await dispatchPhase7RuntimeWithGate(
      {
        domain: 'spotlight',
        action: 'query',
        payload: { root: workspaceRoot, query: 'hello', policy: { enabled: true } },
      },
      { settings: { spotlight: { enabled: true } } },
    );
    expect(mockedReadCapabilitySettings).not.toHaveBeenCalled();
  });

  it('注入非法设置时回落默认并拒绝', async () => {
    /** 查询响应 */
    const response = await dispatchPhase7RuntimeWithGate(
      {
        domain: 'spotlight',
        action: 'query',
        payload: { root: workspaceRoot, query: 'hello', policy: { enabled: true } },
      },
      { settings: { spotlight: { enabled: 'yes' } } },
    );
    expect(response).toMatchObject({ ok: false, code: 'disabled' });
  });

  it('读取器异常时仍放行只读状态', async () => {
    mockedReadCapabilitySettings.mockImplementation(() => {
      throw new Error('store unavailable');
    });
    /** 状态响应 */
    const response = await dispatchPhase7RuntimeWithGate({ domain: 'predict', action: 'status' });
    expect(response.ok).toBe(true);
  });
});
