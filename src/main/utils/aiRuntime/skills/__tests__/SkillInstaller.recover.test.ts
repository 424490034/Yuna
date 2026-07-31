/**
 * @jest-environment node
 */
// info SkillInstaller 中断恢复 TDD 测试
// info 覆盖:recoverInterruptedInstalls(启动时扫描 .bak/.cleanup 恢复安装中断)
// info 基准参照: cherry-studio SkillInstaller.ts

// info mock logger
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { skillInstaller } from '../SkillInstaller';

// info 临时目录辅助
function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `skill-recover-${prefix}-`));
}

// ============================================================================
// info recoverInterruptedInstalls — 中断恢复
// info 参照 cherry-studio: 启动时扫描 .bak/ .cleanup 恢复安装中断
// ============================================================================
describe('recoverInterruptedInstalls — 中断恢复', () => {
  let storageRoot: string;

  beforeEach(() => {
    storageRoot = makeTempDir('storage');
  });

  afterEach(() => {
    fs.rmSync(storageRoot, { recursive: true, force: true });
  });

  // info 测试用例 1: 应恢复 .bak 备份目录(重命名为原名)
  it('应恢复 .bak 备份目录(重命名为原名)', async () => {
    // info 模拟安装中断:原目录被重命名为 .bak
    const originalName = 'my-skill';
    const bakDir = path.join(storageRoot, `${originalName}.bak`);
    const originalDir = path.join(storageRoot, originalName);

    // info 创建 .bak 目录(模拟已备份的目录)
    fs.mkdirSync(bakDir, { recursive: true });
    fs.writeFileSync(path.join(bakDir, 'SKILL.md'), '---\nname: My Skill\n---\n# My Skill');

    // info 确保原目录不存在
    if (fs.existsSync(originalDir)) {
      fs.rmSync(originalDir, { recursive: true, force: true });
    }

    await skillInstaller.recoverInterruptedInstalls(storageRoot);

    // info .bak 目录应被恢复为原名
    expect(fs.existsSync(originalDir)).toBe(true);
    expect(fs.existsSync(path.join(originalDir, 'SKILL.md'))).toBe(true);
    // info .bak 目录应被删除
    expect(fs.existsSync(bakDir)).toBe(false);
  });

  // info 测试用例 2: 应清理 .cleanup 标记目录
  it('应清理 .cleanup 标记目录', async () => {
    // info 模拟安装失败:新目录被标记为 .cleanup
    const cleanupDir = path.join(storageRoot, 'failed-skill.cleanup');

    fs.mkdirSync(cleanupDir, { recursive: true });
    fs.writeFileSync(path.join(cleanupDir, 'partial-file.txt'), 'incomplete');

    await skillInstaller.recoverInterruptedInstalls(storageRoot);

    // info .cleanup 目录应被删除
    expect(fs.existsSync(cleanupDir)).toBe(false);
  });

  // info 测试用例 3: 应处理空存储根目录
  it('应处理空存储根目录(无任何 .bak 或 .cleanup)', async () => {
    // info storageRoot 为空目录
    await expect(
      skillInstaller.recoverInterruptedInstalls(storageRoot),
    ).resolves.toBeUndefined();
  });

  // info 测试用例 4: .bak 原目录已存在时跳过恢复
  it('.bak 原目录已存在时跳过恢复(不覆盖)', async () => {
    const originalName = 'existing-skill';
    const bakDir = path.join(storageRoot, `${originalName}.bak`);
    const originalDir = path.join(storageRoot, originalName);

    // info 创建原目录(已存在)
    fs.mkdirSync(originalDir, { recursive: true });
    fs.writeFileSync(path.join(originalDir, 'SKILL.md'), '---\nname: Existing\n---\n# Existing');

    // info 创建 .bak 目录
    fs.mkdirSync(bakDir, { recursive: true });
    fs.writeFileSync(path.join(bakDir, 'SKILL.md'), '---\nname: Backup\n---\n# Backup');

    await skillInstaller.recoverInterruptedInstalls(storageRoot);

    // info 原目录应保持不变
    const content = fs.readFileSync(path.join(originalDir, 'SKILL.md'), 'utf-8');
    expect(content).toContain('Existing');

    // info .bak 目录应被清理(不再需要)
    // info 注意:行为取决于实现,可能清理也可能保留
  });

  // info 测试用例 5: 同时存在多个 .bak 和 .cleanup 时全部处理
  it('同时存在多个 .bak 和 .cleanup 时全部处理', async () => {
    // info 创建多个 .bak
    fs.mkdirSync(path.join(storageRoot, 'skill-a.bak'), { recursive: true });
    fs.writeFileSync(path.join(storageRoot, 'skill-a.bak', 'SKILL.md'), 'a');

    fs.mkdirSync(path.join(storageRoot, 'skill-b.bak'), { recursive: true });
    fs.writeFileSync(path.join(storageRoot, 'skill-b.bak', 'SKILL.md'), 'b');

    // info 创建多个 .cleanup
    fs.mkdirSync(path.join(storageRoot, 'failed-1.cleanup'), { recursive: true });
    fs.mkdirSync(path.join(storageRoot, 'failed-2.cleanup'), { recursive: true });

    await skillInstaller.recoverInterruptedInstalls(storageRoot);

    // info 所有 .bak 和 .cleanup 应被处理
    expect(fs.existsSync(path.join(storageRoot, 'skill-a.bak'))).toBe(false);
    expect(fs.existsSync(path.join(storageRoot, 'skill-b.bak'))).toBe(false);
    expect(fs.existsSync(path.join(storageRoot, 'failed-1.cleanup'))).toBe(false);
    expect(fs.existsSync(path.join(storageRoot, 'failed-2.cleanup'))).toBe(false);

    // info 恢复后的目录应存在
    expect(fs.existsSync(path.join(storageRoot, 'skill-a'))).toBe(true);
    expect(fs.existsSync(path.join(storageRoot, 'skill-b'))).toBe(true);
  });

  // info 测试用例 6: 存储根目录不存在时不应抛错
  it('存储根目录不存在时不应抛错', async () => {
    const nonExistentRoot = path.join(storageRoot, 'non-existent');

    await expect(
      skillInstaller.recoverInterruptedInstalls(nonExistentRoot),
    ).resolves.toBeUndefined();
  });

  // info 测试用例 7: .bak 目录为空时仍恢复
  it('.bak 目录为空时仍恢复为空目录', async () => {
    const originalName = 'empty-skill';
    const bakDir = path.join(storageRoot, `${originalName}.bak`);
    const originalDir = path.join(storageRoot, originalName);

    fs.mkdirSync(bakDir, { recursive: true });

    await skillInstaller.recoverInterruptedInstalls(storageRoot);

    // info 空目录也应被恢复
    expect(fs.existsSync(originalDir)).toBe(true);
    expect(fs.existsSync(bakDir)).toBe(false);
  });
});