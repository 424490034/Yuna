/**
 * F 层回归：worker 握手协议、引擎版本清单与 relay 扩展升级判定。
 * 协议与清单均走真实模块；真实原生插件探测需打包环境，见证据模板手工项。
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  encodeOmpFrame,
  IdeToolJsonlParser,
  isKnownWorkerToMainFrameType,
  isMainToWorkerFrame,
  isWorkerToMainFrame,
  readFrameType,
  type IdeToolWorkerToMainFrame,
} from '../../main/utils/ai/tools/ide/protocol';
import { readBundledEngineVersion } from '../../main/utils/ai/tools/ide/engineVersion';
import {
  compareRelayExtensionVersions,
  planRelayExtensionUpgrade,
} from '../../main/utils/ai/tools/ide/worker/browserRelayUpgrade';
import {
  classifyRelayProbeResponse,
  isRelayVersionMismatch,
} from '../../main/utils/ai/tools/ide/worker/browserRelayState';

describe('F 层：worker 握手帧', () => {
  it('ready 帧携带版本与工具清单才视为合法', () => {
    const ready = {
      type: 'ready',
      ideToolVersion: '19.2.1',
      tools: ['read', 'edit', 'grep', 'glob'],
    };
    expect(isWorkerToMainFrame(ready)).toBe(true);
    expect(isKnownWorkerToMainFrameType('ready')).toBe(true);
    expect(readFrameType(ready)).toBe('ready');
    expect(isWorkerToMainFrame({ type: 'ready', tools: [] })).toBe(false);
  });

  it('主进程到 worker 的 call 帧校验必备字段', () => {
    expect(
      isMainToWorkerFrame({
        op: 'call',
        id: 7,
        sessionKey: 's1',
        cwd: '/workspace',
        tool: 'read',
        params: { path: 'a.ts' },
      }),
    ).toBe(true);
    expect(
      isMainToWorkerFrame({
        op: 'call',
        id: 7,
        sessionKey: 's1',
        cwd: '/workspace',
        tool: 'unknown-tool',
      }),
    ).toBe(false);
  });

  it('JSONL 解析器可跨分片还原帧', () => {
    const parser = new IdeToolJsonlParser<IdeToolWorkerToMainFrame>();
    const encoded = encodeOmpFrame({ type: 'ok', id: 1, result: { ok: true } });
    const cut = Math.floor(encoded.length / 2);
    expect(parser.push(encoded.slice(0, cut))).toHaveLength(0);
    const frames = parser.push(encoded.slice(cut));
    expect(frames).toHaveLength(1);
    expect((frames[0] as { id: number }).id).toBe(1);
  });
});

describe('F 层：引擎版本清单', () => {
  let root = '';

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'yuna-regression-engine-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('读取 worker 同目录版本清单', async () => {
    await writeFile(
      path.join(root, 'engine-version.json'),
      `${JSON.stringify({ version: '19.2.1' })}\n`,
      'utf8',
    );
    await expect(readBundledEngineVersion(path.join(root, 'worker.js'))).resolves.toBe('19.2.1');
  });

  it('清单缺失时返回空串而不抛出', async () => {
    await expect(readBundledEngineVersion(path.join(root, 'worker.js'))).resolves.toBe('');
  });
});

describe('F 层：relay 探测与扩展升级', () => {
  it('200 响应识别运行中与已连接，并读取协议版本', () => {
    const snapshot = classifyRelayProbeResponse(200, {
      ompRelayVersion: '19.2.1',
      ompExtensionVersion: '19.2.1',
      ompRelayDiscardedTabsProtocol: 1,
      ompExtensionDiscardedTabsProtocol: 1,
    });
    expect(snapshot).toMatchObject({
      reachable: true,
      running: true,
      connected: true,
      relayVersion: '19.2.1',
      extensionVersion: '19.2.1',
      relayProtocol: 1,
      extensionProtocol: 1,
    });
  });

  it('relay 与扩展版本不一致时标记 mismatch', () => {
    expect(isRelayVersionMismatch('19.2.1', '19.2.0')).toBe(true);
    expect(isRelayVersionMismatch('v19.2.1', '19.2.1')).toBe(false);
    expect(compareRelayExtensionVersions('19.2.0', '19.2.1')).toBe(-1);
  });

  it('未安装时重装，旧版可热更新时规划 upgrade', () => {
    expect(
      planRelayExtensionUpgrade({ engineVersion: '19.2.1', connected: false }),
    ).toMatchObject({ action: 'reinstall', reason: 'extension-not-installed' });

    const upgrade = planRelayExtensionUpgrade({
      engineVersion: '19.2.1',
      installedVersion: '19.2.0',
      runningVersion: '19.2.0',
      connected: true,
    });
    expect(upgrade.action).toBe('upgrade');
    expect(upgrade.installedOutdated).toBe(true);
    expect(upgrade.autoReload).toBe(true);
  });
});
