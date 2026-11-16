// info findRelevantMemories 集成单测：无辅助模型配置时启发式召回、记忆域未初始化零召回
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs/promises';
import { aiLogger } from '../../../logger';
import { appendMemoryNotes, rebuildMemoryIndex } from './memdir';
import * as memdir from './memdir';
import {
  buildRelevantMemoryContext,
  relevantMemoryFailureGate,
  relevantMemoryNoticeGate,
} from './findRelevantMemories';
import { RECALL_FAILURE_PAUSE_MS } from './recallGateCore';

describe('findRelevantMemories — 无辅助模型配置启发式召回', () => {
  let root: string;

  beforeEach(async () => {
    root = path.join(process.cwd(), '.tmp-recall-test', randomUUID());
    await fs.mkdir(root, { recursive: true });
    relevantMemoryFailureGate.reset();
    relevantMemoryNoticeGate.reset();
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    relevantMemoryFailureGate.reset();
    relevantMemoryNoticeGate.reset();
    await fs.rm(root, { recursive: true, force: true });
  });

  it('config 缺省时仍按启发式召回并组装记忆块', async () => {
    await appendMemoryNotes(root, [
      {
        title: '构建命令',
        description: '项目使用 pnpm 构建',
        type: 'project',
        content: '使用 pnpm run build 构建。',
      },
    ]);
    const block = await buildRelevantMemoryContext({
      workspaceRoot: root,
      query: 'pnpm 构建命令是什么',
    });
    expect(block).toContain('Relevant memories');
    expect(block).toContain('使用 pnpm run build 构建。');
  });

  it('记忆域未初始化（无 MEMORY.md 入口）零召回', async () => {
    const block = await buildRelevantMemoryContext({
      workspaceRoot: root,
      query: '任意查询',
    });
    expect(block).toBe('');
  });

  it('召回出站过凭据脱敏闸：写入侧盲区形态被稳定占位兜底', async () => {
    // info github_pat_ 长格式不在写入侧前缀正则（sk|pk|ghp|gho|ghs|xox）覆盖内，
    // info 经召回出站闸转稳定命名占位（provider 可见内容不含凭据原文）
    const token = 'github_pat_' + 'c'.repeat(30);
    await fs.mkdir(path.join(root, '.yuna', 'memory'), { recursive: true });
    await fs.writeFile(
      path.join(root, '.yuna', 'memory', 'deploy凭据.md'),
      [
        '---',
        'name: 部署凭据',
        'description: 部署凭据令牌记录',
        'type: project',
        'veracity: stated',
        'trustTier: STATED',
        `updated: ${new Date().toISOString()}`,
        '---',
        '',
        `部署时使用 ${token} 拉取镜像。`,
        '',
      ].join('\n'),
      'utf-8',
    );
    // info 重建入口索引：手写主题文件纳入清单（appendMemoryNotes 仅自身写入后重建）
    await rebuildMemoryIndex(root);
    const block = await buildRelevantMemoryContext({
      workspaceRoot: root,
      query: '部署凭据 令牌 拉取镜像',
    });
    expect(block).not.toContain(token);
    expect(block).toContain('<secret:GitHubToken>');
  });

  it('召回出站过凭据脱敏闸：旧条目无凭据原文时无损透传', async () => {
    const raw = '旧记忆内容：使用 pnpm run build 构建，无任何凭据形态。';
    await appendMemoryNotes(root, [
      {
        title: '构建命令',
        description: '项目构建方式',
        type: 'project',
        content: raw,
      },
    ]);
    const block = await buildRelevantMemoryContext({
      workspaceRoot: root,
      query: '构建命令是什么',
    });
    expect(block).toContain(raw);
  });

  it('与任务无关的记忆不注入且不占用 token 预算', async () => {
    await appendMemoryNotes(root, [
      {
        title: '构建命令',
        description: '项目使用 pnpm 构建',
        type: 'project',
        content: '使用 pnpm run build 构建。',
      },
      {
        title: '部署流程',
        description: '生产环境部署流程',
        type: 'reference',
        content: '使用 kubectl 将镜像部署到集群。',
      },
    ]);
    const block = await buildRelevantMemoryContext({
      workspaceRoot: root,
      query: 'pnpm 构建命令是什么',
    });
    expect(block).toContain('使用 pnpm run build 构建。');
    expect(block).not.toContain('kubectl');
  });

  it('召回失败一次后暂停，冷却结束前不再调用召回后端', async () => {
    await appendMemoryNotes(root, [
      {
        title: '构建命令',
        description: '项目使用 pnpm 构建',
        type: 'project',
        content: '使用 pnpm run build 构建。',
      },
    ]);
    const now = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(now);
    const scan = jest
      .spyOn(memdir, 'scanMemoryTopicFiles')
      .mockRejectedValueOnce(new Error('recall backend unavailable'));
    expect(await buildRelevantMemoryContext({ workspaceRoot: root, query: 'pnpm 构建' })).toBe('');
    expect(scan).toHaveBeenCalledTimes(1);
    expect(relevantMemoryFailureGate.shouldPause(now)).toBe(true);

    // info 冷却期内直接跳过：不再调用召回后端
    expect(await buildRelevantMemoryContext({ workspaceRoot: root, query: 'pnpm 构建' })).toBe('');
    expect(scan).toHaveBeenCalledTimes(1);

    // info 冷却结束后重试并恢复召回
    clock.mockReturnValue(now + RECALL_FAILURE_PAUSE_MS);
    expect(await buildRelevantMemoryContext({ workspaceRoot: root, query: 'pnpm 构建' })).toContain(
      '使用 pnpm run build 构建。',
    );
    expect(scan).toHaveBeenCalledTimes(2);
  });

  it('召回失败提示脱敏、有界且同一失败不重复刷屏', async () => {
    await appendMemoryNotes(root, [
      {
        title: '构建命令',
        description: '项目使用 pnpm 构建',
        type: 'project',
        content: '使用 pnpm run build 构建。',
      },
    ]);
    const token = `ghp_${'a'.repeat(30)}`;
    jest
      .spyOn(memdir, 'scanMemoryTopicFiles')
      .mockRejectedValue(new Error(`recall failed with ${token} ${'x'.repeat(500)}`));
    const warn = jest.spyOn(aiLogger, 'warn').mockImplementation(() => undefined);
    // info logger 可能已被其他用例包裹：清空历史调用，只统计本次失败提示
    warn.mockClear();

    expect(await buildRelevantMemoryContext({ workspaceRoot: root, query: 'pnpm 构建' })).toBe('');
    expect(warn).toHaveBeenCalledTimes(1);
    const message = String(warn.mock.calls[0]?.[0] ?? '');
    expect(message).not.toContain(token);
    expect(message.length).toBeLessThan(260);

    // info 失败暂停被手动解除后，相同失败仍处于提示冷却期：不重复刷屏
    relevantMemoryFailureGate.reset();
    expect(await buildRelevantMemoryContext({ workspaceRoot: root, query: 'pnpm 构建' })).toBe('');
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
