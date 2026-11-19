/**
 * 计划与命令验收（P10）
 *
 * 覆盖批准计划落盘、交接块截断、审批反向重放、命令注册冲突与磁盘发现优先级。
 */
import { describe, expect, it } from '@jest/globals';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  appendPlanApprovalRecord,
  isPlanApprovedForExecution,
  resolveApprovedPlanReference,
  type PlanApprovalRecord,
} from '../planApprovalCore';
import {
  autosaveApprovedPlan,
  defaultPlanAutosaveDir,
  planSaveFileName,
} from '../planAutosaveCore';
import { buildPlanHandoffBlock, resolvePlanHandoffSummary } from '../planHandoffCore';
import {
  scanCommandDirectories,
  mergeDiscoveredCommands,
  type DiscoveredCommandEntry,
} from '../commandDiscoveryCore';
import { createSlashCommandRegistry } from '../slashCommandRegistryCore';

describe('P10 计划保存与恢复', () => {
  it('批准计划落盘后可按路径生成只读交接块', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-p10-plan-'));
    try {
      const content = '# 实施计划\n\n1. 写测试\n2. 写实现\n';
      const saved = await autosaveApprovedPlan({
        enabled: true,
        cwd: root,
        title: '实现登录',
        planContent: content,
      });
      expect(saved).not.toBeNull();
      expect(path.dirname(saved!)).toBe(defaultPlanAutosaveDir(root));
      expect(path.basename(saved!)).toBe(planSaveFileName('实现登录'));
      expect(await fs.readFile(saved!, 'utf8')).toBe(content);

      const summary = resolvePlanHandoffSummary({
        workspaceRoot: root,
        markdown: content,
        title: '实现登录',
        absPath: saved!,
      });
      const block = buildPlanHandoffBlock(summary);
      expect(summary?.relPath).toBe(path.relative(root, saved!).replace(/\\/g, '/'));
      expect(block).toContain('计划标题：实现登录');
      expect(block).toContain(summary!.relPath!);
      expect(block).toContain('写测试');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('过长计划正文按上限截断，空正文不注入', () => {
    const summary = resolvePlanHandoffSummary({
      workspaceRoot: '/ws',
      markdown: 'x'.repeat(5000),
      title: '长计划',
    });
    const block = buildPlanHandoffBlock(summary);
    expect(block).toContain('已截断');
    expect(block.length).toBeLessThan(4200);
    expect(resolvePlanHandoffSummary({ workspaceRoot: '/ws', markdown: '   ' })).toBeUndefined();
    expect(buildPlanHandoffBlock(undefined)).toBe('');
  });

  it('批准路径在进出计划模式后恢复，并做路径归一匹配', () => {
    let records: PlanApprovalRecord[] = [];
    records = appendPlanApprovalRecord(records, { mode: 'plan' });
    expect(resolveApprovedPlanReference(records)).toBeNull();

    records = appendPlanApprovalRecord(records, {
      mode: 'none',
      approvedPlanFilePath: 'C:\\Work\\Plans\\LOGIN_PLAN.md',
      approvedPlanTitle: '登录',
    });
    const reference = resolveApprovedPlanReference(records);
    expect(reference).toEqual({ path: 'C:\\Work\\Plans\\LOGIN_PLAN.md', title: '登录' });
    expect(
      isPlanApprovedForExecution(reference, { path: 'c:/work/plans/login_plan.md' }),
    ).toBe(true);
    expect(isPlanApprovedForExecution(reference, { path: 'c:/work/plans/other.md' })).toBe(false);

    records = appendPlanApprovalRecord(records, { mode: 'plan_paused' });
    expect(resolveApprovedPlanReference(records)).toBeNull();

    records = appendPlanApprovalRecord(records, {
      mode: 'none',
      approvedPlanFilePath: 'C:\\Work\\Plans\\LOGIN_PLAN.md',
    });
    expect(resolveApprovedPlanReference(records)?.path).toBe('C:\\Work\\Plans\\LOGIN_PLAN.md');
  });
});

describe('P10 命令可用', () => {
  it('注册表按名称归一解析，同名异源报告冲突且不覆盖', () => {
    const registry = createSlashCommandRegistry();
    expect(
      registry.register({
        name: '/Deploy',
        description: '部署',
        inlineHint: '<env>',
        subcommands: [{ name: 'preview', description: '预览' }],
        source: 'builtin',
      }).ok,
    ).toBe(true);
    expect(registry.resolve('deploy')?.description).toBe('部署');
    expect(registry.resolve('DEPLOY')?.subcommands?.[0]?.name).toBe('preview');
    const conflict = registry.register({ name: 'deploy', description: '插件版本', source: 'plugin' });
    expect(conflict.ok).toBe(false);
    expect(conflict.conflict?.existingSource).toBe('builtin');
    expect(registry.resolve('deploy')?.description).toBe('部署');
    expect(registry.conflicts()).toHaveLength(1);
    expect(registry.unregister('deploy', 'plugin')).toBe(false);
    expect(registry.unregister('deploy', 'builtin')).toBe(true);
    expect(registry.list()).toEqual([]);
  });

  it('磁盘命令可发现且项目级覆盖用户级', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-p10-cmd-'));
    try {
      const projectDir = path.join(root, 'project', '.yuna', 'commands');
      const userDir = path.join(root, 'user', '.yuna', 'commands');
      await fs.mkdir(projectDir, { recursive: true });
      await fs.mkdir(userDir, { recursive: true });
      await fs.writeFile(
        path.join(projectDir, 'deploy.md'),
        '---\nname: deploy\ndescription: 项目部署\nside: true\ninvocation: prompt\n---\n项目部署步骤 $ARGUMENTS\n',
        'utf8',
      );
      await fs.writeFile(
        path.join(userDir, 'deploy.md'),
        '---\ndescription: 用户部署\n---\n用户部署步骤\n',
        'utf8',
      );
      await fs.writeFile(path.join(userDir, 'review.md'), '---\ndescription: 复核\n---\n复核变更\n', 'utf8');

      const deps = {
        readdir: async (dir: string) =>
          (await fs.readdir(dir, { withFileTypes: true })).map((entry) => ({
            name: entry.name,
            isFile: entry.isFile(),
          })),
        readFile: (file: string) => fs.readFile(file, 'utf8'),
      };
      const project = await scanCommandDirectories({ dirsAbs: [projectDir], deps });
      const user = await scanCommandDirectories({ dirsAbs: [userDir], deps });
      const merged = mergeDiscoveredCommands({ project, user, takenSlash: new Set(['help']) });

      const deploy = merged.find((entry) => entry.slash === 'deploy');
      expect(deploy).toMatchObject({
        slash: 'deploy',
        description: '项目部署',
        side: true,
        invocation: 'prompt',
        body: '项目部署步骤 $ARGUMENTS',
      });
      expect(merged.map((entry) => entry.slash).sort()).toEqual(['deploy', 'review']);
      const userReview: DiscoveredCommandEntry | undefined = merged.find(
        (entry) => entry.slash === 'review',
      );
      expect(userReview?.body).toBe('复核变更');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
