/**
 * @jest-environment node
 */
/**
 * cordisFsIntentBridge 单元测试：护栏语义 / 观测登记 / 无运行时直通 / 监听器缺陷。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  deriveFsVersion,
  dispatchFsIntent,
  emitFsObserved,
  readFsObservedVersion,
  recordFsObservation,
  resetFsObservations,
  verifyFsGuard,
} from '../cordisFsIntentBridge';

/** 临时目录 */
let tempDir: string;
/** 测试文件 */
let filePath: string;

beforeAll(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cordis-fs-intent-'));
  filePath = path.join(tempDir, 'a.txt');
  fs.writeFileSync(filePath, 'v1', 'utf8');
});

afterAll(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

beforeEach(() => {
  resetFsObservations();
});

describe('deriveFsVersion', () => {
  it('存在文件返回稳定版本串', () => {
    const version = deriveFsVersion(filePath);
    expect(typeof version).toBe('string');
    expect(version).toBe(deriveFsVersion(filePath));
  });

  it('不存在文件返回 undefined', () => {
    expect(deriveFsVersion(path.join(tempDir, 'missing.txt'))).toBeUndefined();
  });

  it('内容是目录时返回 undefined（只认普通文件）', () => {
    expect(deriveFsVersion(tempDir)).toBeUndefined();
  });

  it('内容变化后版本随之变化', () => {
    const before = deriveFsVersion(filePath);
    fs.writeFileSync(filePath, 'v2-longer', 'utf8');
    const after = deriveFsVersion(filePath);
    expect(after).not.toBe(before);
    fs.writeFileSync(filePath, 'v1', 'utf8');
  });
});

describe('观测登记', () => {
  it('登记后可读回，清空后消失', () => {
    recordFsObservation(filePath, 'v-1');
    expect(readFsObservedVersion(filePath)).toBe('v-1');
    recordFsObservation(filePath, undefined);
    expect(readFsObservedVersion(filePath)).toBeUndefined();
  });
});

describe('verifyFsGuard', () => {
  it('createIfAbsent 且文件不存在时通过', () => {
    expect(
      verifyFsGuard({
        absPath: filePath,
        guard: { kind: 'createIfAbsent' },
        currentVersion: undefined,
      }),
    ).toBeUndefined();
  });

  it('createIfAbsent 但文件已存在时拒绝', () => {
    expect(
      verifyFsGuard({
        absPath: filePath,
        guard: { kind: 'createIfAbsent' },
        currentVersion: 'v1',
      }),
    ).toContain('文件已存在');
  });

  it('replaceIfVersion 版本一致时通过', () => {
    expect(
      verifyFsGuard({
        absPath: filePath,
        guard: { kind: 'replaceIfVersion', version: 'v1' },
        currentVersion: 'v1',
      }),
    ).toBeUndefined();
  });

  it('replaceIfVersion 版本不一致时拒绝', () => {
    expect(
      verifyFsGuard({
        absPath: filePath,
        guard: { kind: 'replaceIfVersion', version: 'v1' },
        currentVersion: 'v2',
      }),
    ).toContain('观测后被改动');
  });

  it('版本护栏但目标不存在时拒绝', () => {
    expect(
      verifyFsGuard({
        absPath: filePath,
        guard: { version: 'v1' },
        currentVersion: undefined,
      }),
    ).toContain('文件不存在');
  });
});

describe('dispatchFsIntent（无 cordis 运行时）', () => {
  it('运行时未启动时返回未认领并带已观测版本', async () => {
    recordFsObservation(filePath, 'v-x');
    const result = await dispatchFsIntent({ event: 'fs/write-intent', absPath: filePath });
    expect(result.claimed).toBe(false);
    expect(result.observedVersion).toBe('v-x');
  });
});

describe('emitFsObserved（无 cordis 运行时）', () => {
  it('登记 present 观测到版本表', () => {
    emitFsObserved({ absPath: filePath, observation: { kind: 'present', version: 'v-9' } });
    expect(readFsObservedVersion(filePath)).toBe('v-9');
  });

  it('登记 absent 观测时清除版本', () => {
    recordFsObservation(filePath, 'v-9');
    emitFsObserved({ absPath: filePath, observation: { kind: 'absent' } });
    expect(readFsObservedVersion(filePath)).toBeUndefined();
  });
});
