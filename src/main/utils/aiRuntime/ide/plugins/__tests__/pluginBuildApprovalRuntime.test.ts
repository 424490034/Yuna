/**
 * @jest-environment node
 */
/**
 * pluginBuildApprovalRuntime 用例：无脚本直通、记住的选择生效、无询问通道按拒绝、
 * 允许后执行脚本、脚本失败抛出可读错误码。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { runPluginBuildGate } from '../pluginBuildApprovalRuntime';
import {
  forgetPluginBuildDecision,
  rememberPluginBuildDecision,
} from '../pluginBuildApprovalStore';

/** 创建带 package.json 的临时插件目录 */
function makePluginDir(scripts: Record<string, string> | null): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-build-gate-'));
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ name: 'demo', version: '1.0.0', ...(scripts ? { scripts } : {}) }),
    'utf8',
  );
  return dir;
}

const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  forgetPluginBuildDecision('gate-market', 'demo');
});

/** 创建并登记清理 */
function pluginDir(scripts: Record<string, string> | null): string {
  const dir = makePluginDir(scripts);
  created.push(dir);
  return dir;
}

describe('runPluginBuildGate', () => {
  it('无构建脚本时直通，不询问也不执行', async () => {
    const asker = jest.fn();
    const result = await runPluginBuildGate({
      pluginDir: pluginDir({ test: 'jest' }),
      pluginName: 'demo',
      marketplaceName: 'gate-market',
      askBuildApproval: asker,
    });
    expect(result).toEqual({ hasBuildScripts: false, decision: 'not-needed', executedScripts: [] });
    expect(asker).not.toHaveBeenCalled();
  });

  it('无询问通道时含脚本插件按拒绝处理', async () => {
    const result = await runPluginBuildGate({
      pluginDir: pluginDir({ postinstall: 'node -e "process.exit(1)"' }),
      pluginName: 'demo',
      marketplaceName: 'gate-market',
    });
    expect(result).toEqual({ hasBuildScripts: true, decision: 'deny', executedScripts: [] });
  });

  it('用户放行后执行脚本并按需记住选择', async () => {
    const marker = path.join(os.tmpdir(), `yuna-build-marker-${Date.now()}.txt`);
    created.push(marker);
    const dir = pluginDir({ postinstall: `node -e "require('fs').writeFileSync(process.argv[1],'ok')" ${marker}` });
    const asker = jest.fn().mockResolvedValue({ decision: 'allow', remember: true });
    const result = await runPluginBuildGate({
      pluginDir: dir,
      pluginName: 'demo',
      marketplaceName: 'gate-market',
      askBuildApproval: asker,
    });
    expect(result.decision).toBe('allow');
    expect(result.executedScripts).toEqual(['postinstall']);
    expect(asker).toHaveBeenCalledTimes(1);
    // info 第二次安装直接沿用记住的选择，不再询问
    const second = await runPluginBuildGate({
      pluginDir: dir,
      pluginName: 'demo',
      marketplaceName: 'gate-market',
      askBuildApproval: asker,
    });
    expect(second.decision).toBe('allow');
    expect(asker).toHaveBeenCalledTimes(1);
  });

  it('用户拒绝后跳过脚本但安装继续', async () => {
    const asker = jest.fn().mockResolvedValue({ decision: 'deny', remember: false });
    const result = await runPluginBuildGate({
      pluginDir: pluginDir({ postinstall: 'node -e "process.exit(1)"' }),
      pluginName: 'demo',
      marketplaceName: 'gate-market',
      askBuildApproval: asker,
    });
    expect(result).toEqual({ hasBuildScripts: true, decision: 'deny', executedScripts: [] });
  });

  it('预构建包跳过 prepare，仅保留安装期脚本审批', async () => {
    const asker = jest.fn();
    const result = await runPluginBuildGate({
      pluginDir: pluginDir({ prepare: 'node -e "process.exit(7)"' }),
      pluginName: 'demo',
      marketplaceName: 'gate-market',
      prebuiltPackage: true,
      askBuildApproval: asker,
    });
    expect(result).toEqual({ hasBuildScripts: true, decision: 'not-needed', executedScripts: [] });
    expect(asker).not.toHaveBeenCalled();
  });

  it('预构建包仍对 postinstall 执行显式审批', async () => {
    const asker = jest.fn().mockResolvedValue({ decision: 'deny', remember: false });
    const result = await runPluginBuildGate({
      pluginDir: pluginDir({
        prepare: 'node -e "process.exit(7)"',
        postinstall: 'node -e "process.exit(8)"',
      }),
      pluginName: 'demo',
      marketplaceName: 'gate-market',
      prebuiltPackage: true,
      askBuildApproval: asker,
    });
    expect(result.decision).toBe('deny');
    expect(asker).toHaveBeenCalledWith({
      pluginName: 'demo',
      scripts: [{ name: 'postinstall', command: 'node -e "process.exit(8)"' }],
    });
  });

  it('已记住拒绝时直接跳过且不再询问', async () => {
    rememberPluginBuildDecision('gate-market', 'demo', 'deny');
    const asker = jest.fn();
    const result = await runPluginBuildGate({
      pluginDir: pluginDir({ postinstall: 'node -e "process.exit(1)"' }),
      pluginName: 'demo',
      marketplaceName: 'gate-market',
      askBuildApproval: asker,
    });
    expect(result.decision).toBe('deny');
    expect(asker).not.toHaveBeenCalled();
  });

  it('脚本执行失败抛出可读错误码（不外泄命令原文）', async () => {
    const asker = jest.fn().mockResolvedValue({ decision: 'allow', remember: false });
    await expect(
      runPluginBuildGate({
        pluginDir: pluginDir({ postinstall: 'node -e "process.exit(3)"' }),
        pluginName: 'demo',
        marketplaceName: 'gate-market',
        askBuildApproval: asker,
      }),
    ).rejects.toThrow('plugin-build-failed:postinstall');
  });

  it('插件目录缺少 package.json 时按无脚本处理', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-build-empty-'));
    created.push(dir);
    const result = await runPluginBuildGate({
      pluginDir: dir,
      pluginName: 'demo',
      marketplaceName: 'gate-market',
    });
    expect(result.decision).toBe('not-needed');
  });
});
