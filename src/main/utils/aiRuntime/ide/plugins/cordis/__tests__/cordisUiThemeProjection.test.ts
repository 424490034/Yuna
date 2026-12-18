/**
 * @jest-environment node
 */
// info ui-theme 投影链路单测：生成模块契约、overlay 行声明、投影服务行为与主题源读取
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// info electron 桩：userData 指向 tmpdir 隔离（生成的兼容模块落盘 userData/cordis-hooks）
jest.mock('electron', () => ({
  app: {
    getPath: (name: string) =>
      name === 'userData'
        ? path.join(os.tmpdir(), `yuna-ui-theme-${process.pid}`)
        : os.tmpdir(),
  },
}));

// info settingsStore 桩：存储缺席回落 system（不触达真实 electron Store）
jest.mock('../../../../../nodeServer/server/ideAsync/settingsRpc', () => ({
  settingsStore: {
    get: () => undefined,
  },
}));

import {
  ensureCordisCompatModules,
  ensureUiThemeCompatModule,
} from '../cordisResolveHook';
import { composeBundleRows } from '../services/cordisBundleOverlay';
import {
  normalizeIdeUiColorMode,
  projectIdeColorModeToUiTheme,
  triggerIdeColorModeProjection,
} from '../services/cordisUiThemeProjection';
import { readIdeUiColorMode } from '../services/cordisUiThemeSource';

// info updateBundleRowConfig 桩：绕开 mountedRows 登记门禁（jest 沙箱无 bundle 挂载流程）
const updateBundleRowConfigMock = jest.fn<
  Promise<boolean>,
  [ctx: unknown, rowId: string, config: unknown]
>();
jest.mock('../services/cordisBundleMount', () => ({
  updateBundleRowConfig: (
    ctx: unknown,
    rowId: string,
    config: unknown,
  ): Promise<boolean> => updateBundleRowConfigMock(ctx, rowId, config),
}));

// info cordisRuntime 桩：getRootCtx 可控（jest 沅环境无运行时初始化）
const getRootCtxMock = jest.fn<unknown, []>();
jest.mock('../cordisRuntime', () => ({
  getRootCtx: () => getRootCtxMock(),
}));

describe('ui-theme 投影链路', () => {
  it('ensureUiThemeCompatModule 落盘生成模块并注册进兼容映射', () => {
    const hookDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-ui-theme-'));
    const modulePath = ensureUiThemeCompatModule(hookDir);
    expect(modulePath).toBeTruthy();
    expect(fs.existsSync(modulePath as string)).toBe(true);
    const map = ensureCordisCompatModules(hookDir);
    const expected = pathToFileURL(modulePath as string).href;
    expect(map['@deepseek-ai/dsh-client-ui-theme']).toBe(expected);
  });

  it('生成模块源码契约（schemastery 导入、Config/apply 导出、volatile 字段）', () => {
    const hookDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-ui-theme-'));
    const modulePath = ensureUiThemeCompatModule(hookDir) as string;
    const source = fs.readFileSync(modulePath, 'utf8');
    expect(source).toContain("from '@deepseek-ai/schemastery'");
    expect(source).toContain('export { Config }');
    expect(source).not.toContain('export default');
    expect(source).toContain('export function apply');
    expect(source).toContain("z.string().default('system').volatile()");
    expect(source).not.toContain('.volatile();\n\nexport { Config }');
    expect(source).not.toContain('}).volatile()');
  });

  it('composeBundleRows 声明 ui-theme 行（id=ui-theme，config.preference 初值 system）', () => {
    const rows = composeBundleRows();
    const row = rows.find((entry) => entry.id === 'ui-theme');
    expect(row).toBeDefined();
    expect(row?.name).toBe('@deepseek-ai/dsh-client-ui-theme');
    expect((row?.config as { preference?: unknown } | undefined)?.preference).toBe('system');
  });

  it('normalizeIdeUiColorMode 合法值透传、非法值回落 system', () => {
    expect(normalizeIdeUiColorMode('light')).toBe('light');
    expect(normalizeIdeUiColorMode('dark')).toBe('dark');
    expect(normalizeIdeUiColorMode('system')).toBe('system');
    expect(normalizeIdeUiColorMode(undefined)).toBe('system');
    expect(normalizeIdeUiColorMode('blue')).toBe('system');
  });

  it('projectIdeColorModeToUiTheme 经 updateBundleRowConfig 写入 {preference}', async () => {
    getRootCtxMock.mockReturnValue({ loader: true });
    updateBundleRowConfigMock.mockResolvedValue(true);
    const ok = await projectIdeColorModeToUiTheme('dark');
    expect(ok).toBe(true);
    expect(updateBundleRowConfigMock).toHaveBeenCalledWith(
      expect.anything(),
      'ui-theme',
      { preference: 'dark' },
    );
    getRootCtxMock.mockReset();
    updateBundleRowConfigMock.mockReset();
  });

  it('projectIdeColorModeToUiTheme 投影失败时返回 false 不抛错', async () => {
    getRootCtxMock.mockReturnValue({ loader: true });
    updateBundleRowConfigMock.mockResolvedValue(false);
    await expect(projectIdeColorModeToUiTheme('dark')).resolves.toBe(false);
    getRootCtxMock.mockReset();
    updateBundleRowConfigMock.mockReset();
  });

  it('projectIdeColorModeToUiTheme 根 ctx 缺席时返回 false 不抛错', async () => {
    getRootCtxMock.mockReturnValue(undefined);
    await expect(projectIdeColorModeToUiTheme('dark')).resolves.toBe(false);
    getRootCtxMock.mockReset();
  });

  it('triggerIdeColorModeProjection 失败静默（不向调用方抛错）', () => {
    getRootCtxMock.mockImplementation(() => {
      throw new Error('boom');
    });
    expect(() => triggerIdeColorModeProjection('light')).not.toThrow();
    getRootCtxMock.mockReset();
  });

  it('readIdeUiColorMode 存储缺席时回落 system', () => {
    expect(readIdeUiColorMode()).toBe('system');
  });
});
