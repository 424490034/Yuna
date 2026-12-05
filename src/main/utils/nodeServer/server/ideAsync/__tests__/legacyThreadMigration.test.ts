/**
 * legacyThreadMigration 核心测试：旧默认工作区会话归集到 yuna-ai/legacy。
 *
 * 覆盖：无归属/主目录归属会话迁移、真实项目工作区不动、JSONL 文件移动、幂等与目标已存在。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  migrateLegacyThreadsCore,
  type LegacyMigrationThread,
} from '../legacyThreadMigrationCore';
import { folderIdentityOf } from '../workspaceSnapshot';
import { sanitizeSegment } from '../../../../aiRuntime/ide/session/sessionStoreCore';

/** 临时会话根与目录 */
let baseDir = '';
let sessionRoot = '';
let homeRoot = '';
let legacyRoot = '';

/** 写旧会话文件 */
function writeSession(workspaceKey: string, threadId: string, content: string): string {
  const dir = path.join(sessionRoot, sanitizeSegment(workspaceKey));
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${sanitizeSegment(threadId)}.jsonl`);
  fs.writeFileSync(file, content, 'utf8');
  return file;
}

/** 迁移文件移动（真实 fs） */
function moveFile(from: string, to: string): boolean {
  if (!fs.existsSync(from)) {
    return false;
  }
  fs.mkdirSync(path.dirname(to), { recursive: true });
  if (fs.existsSync(to)) {
    fs.rmSync(from, { force: true });
    return false;
  }
  fs.renameSync(from, to);
  return true;
}

beforeEach(() => {
  baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'legacy-mig-'));
  sessionRoot = path.join(baseDir, 'yuna-sessions');
  homeRoot = path.join(baseDir, 'home');
  legacyRoot = path.join(homeRoot, 'yuna-ai', 'legacy');
  fs.mkdirSync(legacyRoot, { recursive: true });
});

afterEach(() => {
  fs.rmSync(baseDir, { recursive: true, force: true });
});

describe('migrateLegacyThreadsCore', () => {
  it('无归属与主目录归属会话迁到 legacy，文件同步移动', () => {
    const untitledFile = writeSession('untitled', 't-null', '{"a":1}\n');
    const homeFile = writeSession(homeRoot, 't-home', '{"b":2}\n');
    const threads: LegacyMigrationThread[] = [
      { id: 't-null', workspaceRoot: null },
      { id: 't-home', workspaceRoot: homeRoot },
    ];

    const result = migrateLegacyThreadsCore({
      sessionRoot,
      homeRoot,
      legacyRoot,
      snapshot: { threads },
      moveFile,
    });

    const legacyKey = folderIdentityOf(legacyRoot);
    expect(result).toEqual({ moved: 2, updated: 2 });
    expect(threads[0].workspaceRoot).toBe(legacyKey);
    expect(threads[1].workspaceRoot).toBe(legacyKey);
    expect(fs.existsSync(untitledFile)).toBe(false);
    expect(fs.existsSync(homeFile)).toBe(false);
    expect(
      fs.existsSync(path.join(sessionRoot, sanitizeSegment(legacyKey), `${sanitizeSegment('t-null')}.jsonl`)),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(sessionRoot, sanitizeSegment(legacyKey), `${sanitizeSegment('t-home')}.jsonl`)),
    ).toBe(true);
  });

  it('真实项目工作区会话保持原位', () => {
    const projectRoot = path.join(baseDir, 'proj');
    const projectFile = writeSession(projectRoot, 't-proj', '{"c":3}\n');
    const threads: LegacyMigrationThread[] = [{ id: 't-proj', workspaceRoot: projectRoot }];

    const result = migrateLegacyThreadsCore({
      sessionRoot,
      homeRoot,
      legacyRoot,
      snapshot: { threads },
      moveFile,
    });

    expect(result).toEqual({ moved: 0, updated: 0 });
    expect(threads[0].workspaceRoot).toBe(projectRoot);
    expect(fs.existsSync(projectFile)).toBe(true);
  });

  it('已在 legacy 的会话不重复迁移（幂等）', () => {
    const legacyKey = folderIdentityOf(legacyRoot);
    const threads: LegacyMigrationThread[] = [{ id: 't-done', workspaceRoot: legacyKey }];

    const result = migrateLegacyThreadsCore({
      sessionRoot,
      homeRoot,
      legacyRoot,
      snapshot: { threads },
      moveFile,
    });

    expect(result).toEqual({ moved: 0, updated: 0 });
    expect(threads[0].workspaceRoot).toBe(legacyKey);
  });

  it('桌宠专属线程不归集到 legacy', () => {
    const petFile = writeSession('untitled', 'pet-desktop-main', '{"pet":1}\n');
    const threads: LegacyMigrationThread[] = [
      { id: 'pet-desktop-main', workspaceRoot: null },
    ];

    const result = migrateLegacyThreadsCore({
      sessionRoot,
      homeRoot,
      legacyRoot,
      snapshot: { threads },
      moveFile,
    });

    expect(result).toEqual({ moved: 0, updated: 0 });
    expect(threads[0].workspaceRoot).toBeNull();
    expect(fs.existsSync(petFile)).toBe(true);
  });

  it('目标文件已存在时不覆盖，仍更新归属', () => {
    const legacyKey = folderIdentityOf(legacyRoot);
    writeSession(homeRoot, 't-dup', 'old');
    writeSession(legacyKey, 't-dup', 'new');
    const threads: LegacyMigrationThread[] = [{ id: 't-dup', workspaceRoot: homeRoot }];

    migrateLegacyThreadsCore({
      sessionRoot,
      homeRoot,
      legacyRoot,
      snapshot: { threads },
      moveFile,
    });

    expect(threads[0].workspaceRoot).toBe(legacyKey);
    const legacyFile = path.join(
      sessionRoot,
      sanitizeSegment(legacyKey),
      `${sanitizeSegment('t-dup')}.jsonl`,
    );
    expect(fs.readFileSync(legacyFile, 'utf8')).toBe('new');
  });
});
