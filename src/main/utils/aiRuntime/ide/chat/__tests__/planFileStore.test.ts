/**
 * 计划文件落盘单测（工作区目录、标题命名、复用既有文件）
 *
 * @jest-environment node
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { saveApprovedPlanToWorkspace, WORKSPACE_PLAN_DIR } from '../planFileStore';

describe('saveApprovedPlanToWorkspace', () => {
  let root: string;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'plan-store-'));
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it('内联计划写入 .yuna/plans 且按标题命名', async () => {
    const file = await saveApprovedPlanToWorkspace(root, {
      planTitle: '支付重构',
      inlineMarkdown: '# 计划\n\n- 第一步',
    });
    expect(file).not.toBeNull();
    expect(path.dirname(file as string)).toBe(path.join(root, WORKSPACE_PLAN_DIR));
    expect(path.basename(file as string)).toBe('支付重构_PLAN.md');
    expect(await fs.readFile(file as string, 'utf-8')).toContain('第一步');
  });

  it('无工作区或无正文不落盘', async () => {
    expect(await saveApprovedPlanToWorkspace(undefined, { inlineMarkdown: 'x' })).toBeNull();
    expect(await saveApprovedPlanToWorkspace(root, { inlineMarkdown: '   ' })).toBeNull();
  });

  it('既有计划文件存在时直接复用不重复写', async () => {
    const existing = path.join(root, 'existing.md');
    await fs.writeFile(existing, '# 既有计划', 'utf-8');
    const file = await saveApprovedPlanToWorkspace(root, {
      fromAbsPath: existing,
      inlineMarkdown: '# 新计划',
    });
    expect(file).toBe(existing);
    await expect(fs.stat(path.join(root, WORKSPACE_PLAN_DIR))).rejects.toBeTruthy();
  });

  it('同名计划不覆盖历史', async () => {
    const first = await saveApprovedPlanToWorkspace(root, {
      planTitle: '同名',
      inlineMarkdown: 'A',
    });
    const second = await saveApprovedPlanToWorkspace(root, {
      planTitle: '同名',
      inlineMarkdown: 'B',
    });
    expect(second).not.toBe(first);
    expect(await fs.readFile(first as string, 'utf-8')).toBe('A');
    expect(await fs.readFile(second as string, 'utf-8')).toBe('B');
  });
});
