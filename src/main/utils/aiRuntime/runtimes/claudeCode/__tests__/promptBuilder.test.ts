/**
 * @jest-environment node
 */
// info promptBuilder 单元测试
// info 验证分层组合：角色层、助手上下文层、工作区层、运行时层、语言层、安全层

import {
  buildDynamicSystemPrompt,
  buildDynamicSystemPromptWithBootstrap,
  loadBuiltinAgentDefinition,
  loadWorkspaceSystemMd,
  loadWorkspaceMemoryFiles,
  resolveLanguageInstruction,
  shouldRunBootstrap,
  SOUL_PROMPT,
  BOOTSTRAP_PROMPT,
  SOUL_CONTENT_THRESHOLD,
  PromptFileCache,
  promptFileCache,
  type PromptBuilderInput,
  type WorkspaceMemoryFiles,
  type BootstrapConfig,
} from '../promptBuilder';

// info 引入文件系统与路径工具，用于 loadWorkspaceSystemMd 临时目录测试
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

// info AC-00: 灵魂层 - SOUL_PROMPT 作为最底层基底
describe('灵魂层 SOUL_PROMPT', () => {
  // info 测试用例 1: SOUL_PROMPT 始终作为提示词首段注入
  it('SOUL_PROMPT 始终作为提示词首段注入', () => {
    const prompt = buildDynamicSystemPrompt({});

    // info SOUL_PROMPT 必须出现在最前面
    expect(prompt.startsWith(SOUL_PROMPT)).toBe(true);
  });

  // info 测试用例 2: 有 agentInstructions 时 SOUL_PROMPT 仍在最前面
  it('有 agentInstructions 时 SOUL_PROMPT 仍在最前面', () => {
    const instructions = '你是一个代码审查专家，专注于安全漏洞检测。';
    const prompt = buildDynamicSystemPrompt({ agentInstructions: instructions });

    expect(prompt.startsWith(SOUL_PROMPT)).toBe(true);
    // info 自定义指令应紧跟在 SOUL_PROMPT 之后
    expect(prompt).toContain(instructions);
  });

  // info 测试用例 3: SOUL_PROMPT 在角色层之前
  it('SOUL_PROMPT 出现在角色层之前', () => {
    const prompt = buildDynamicSystemPrompt({ agentInstructions: '角色层指令' });

    const soulIdx = prompt.indexOf(SOUL_PROMPT);
    const roleIdx = prompt.indexOf('角色层指令');

    expect(soulIdx).toBeGreaterThanOrEqual(0);
    expect(roleIdx).toBeGreaterThan(soulIdx);
  });
});

// info AC-01: 角色层 - agentInstructions 作为首要段落
describe('角色层 agentInstructions', () => {
  // info 测试用例 1: 有 agentInstructions 时作为首要段落
  it('有 agentInstructions 时作为提示词首段', () => {
    const instructions = '你是一个代码审查专家，专注于安全漏洞检测。';
    const prompt = buildDynamicSystemPrompt({ agentInstructions: instructions });

    // info 自定义指令应出现在提示词开头区域（SOUL_PROMPT 之后）
    expect(prompt).toContain(instructions);
    const soulIdx = prompt.indexOf(SOUL_PROMPT);
    const instrIdx = prompt.indexOf(instructions);
    expect(instrIdx).toBeGreaterThan(soulIdx);
  });

  // info 测试用例 2: 无 agentInstructions 时回退到默认模板
  it('无 agentInstructions 时使用内置默认模板', () => {
    const prompt = buildDynamicSystemPrompt({});

    // info 默认模板包含 Plan 模式规则
    expect(prompt).toContain('Plan 模式');
    expect(prompt).toContain('read-only');
    // info 默认模板应位于 SOUL_PROMPT 之后
    const soulIdx = prompt.indexOf(SOUL_PROMPT);
    const defaultIdx = prompt.indexOf('你是一个 AI 编程助手');
    expect(defaultIdx).toBeGreaterThan(soulIdx);
  });

  // info 测试用例 3: 空字符串 agentInstructions 视为无指令，回退默认模板
  it('空字符串 agentInstructions 回退到默认模板', () => {
    const prompt = buildDynamicSystemPrompt({ agentInstructions: '   ' });

    expect(prompt).toContain('Plan 模式');
  });
});

// info AC-02: 工作区层 - cwd 注入
describe('工作区层 cwd', () => {
  // info 测试用例 1: 提供 cwd 时注入工作目录信息
  it('提供 cwd 时注入当前工作区段落', () => {
    const cwd = '/home/user/project';
    const prompt = buildDynamicSystemPrompt({ cwd });

    expect(prompt).toContain('当前工作区');
    expect(prompt).toContain(cwd);
  });

  // info 测试用例 2: 不提供 cwd 时不注入工作区段落
  it('不提供 cwd 时不包含工作区段落', () => {
    const prompt = buildDynamicSystemPrompt({});

    expect(prompt).not.toContain('当前工作区');
  });
});

// info AC-03: 运行时层 - runtimeHints 注入
describe('运行时层 runtimeHints', () => {
  // info 测试用例 1: 注入 Node.js 路径
  it('提供 nodePath 时注入 Node.js 路径', () => {
    const prompt = buildDynamicSystemPrompt({
      runtimeHints: { nodePath: '/usr/local/bin/node' },
    });

    expect(prompt).toContain('运行时工具');
    expect(prompt).toContain('/usr/local/bin/node');
  });

  // info 测试用例 2: 注入 bun 和 uv 路径
  it('提供 bunPath 和 uvPath 时注入对应路径', () => {
    const prompt = buildDynamicSystemPrompt({
      runtimeHints: { bunPath: '/usr/bin/bun', uvPath: '/usr/bin/uv' },
    });

    expect(prompt).toContain('/usr/bin/bun');
    expect(prompt).toContain('/usr/bin/uv');
  });

  // info 测试用例 3: 空对象 runtimeHints 不注入运行时段落
  it('空 runtimeHints 不包含运行时工具段落', () => {
    const prompt = buildDynamicSystemPrompt({ runtimeHints: {} });

    expect(prompt).not.toContain('运行时工具');
  });

  // info 测试用例 4: 不提供 runtimeHints 不注入运行时段落
  it('不提供 runtimeHints 不包含运行时工具段落', () => {
    const prompt = buildDynamicSystemPrompt({});

    expect(prompt).not.toContain('运行时工具');
  });
});

// info AC-04: 语言层 - uiLanguage 注入
describe('语言层 uiLanguage', () => {
  // info 测试用例 1: zh-CN 注入中文响应指令
  it('uiLanguage 为 zh-CN 时注入中文响应指令', () => {
    const prompt = buildDynamicSystemPrompt({ uiLanguage: 'zh-CN' });

    expect(prompt).toContain('请使用中文回复');
  });

  // info 测试用例 2: en-US 注入英文响应指令
  it('uiLanguage 为 en-US 时注入英文响应指令', () => {
    const prompt = buildDynamicSystemPrompt({ uiLanguage: 'en-US' });

    expect(prompt).toContain('Please respond in English');
  });

  // info 测试用例 3: 前缀匹配（zh 匹配中文）
  it('uiLanguage 为 zh 时通过前缀匹配注入中文指令', () => {
    const prompt = buildDynamicSystemPrompt({ uiLanguage: 'zh' });

    expect(prompt).toContain('请使用中文回复');
  });

  // info 测试用例 4: 未知语言不注入语言指令
  it('uiLanguage 为未知语言时不包含语言指令段落', () => {
    const prompt = buildDynamicSystemPrompt({ uiLanguage: 'fr-FR' });

    expect(prompt).not.toContain('请使用中文回复');
    expect(prompt).not.toContain('Please respond in English');
  });

  // info 测试用例 5: 不提供 uiLanguage 时不注入语言指令
  it('不提供 uiLanguage 时不包含语言指令', () => {
    const prompt = buildDynamicSystemPrompt({});

    expect(prompt).not.toContain('请使用中文回复');
  });
});

// info AC-05: 安全层 - channelMode 注入
describe('安全层 channelMode', () => {
  // info 测试用例 1: channelMode 为 true 时注入安全策略
  it('channelMode 为 true 时注入外部渠道安全策略', () => {
    const prompt = buildDynamicSystemPrompt({ channelMode: true });

    expect(prompt).toContain('外部渠道安全策略');
    expect(prompt).toContain('禁止破坏性操作');
  });

  // info 测试用例 2: channelMode 为 false 时不注入安全策略
  it('channelMode 为 false 时不包含安全策略段落', () => {
    const prompt = buildDynamicSystemPrompt({ channelMode: false });

    expect(prompt).not.toContain('外部渠道安全策略');
  });

  // info 测试用例 3: 不提供 channelMode 时不注入安全策略
  it('不提供 channelMode 时不包含安全策略段落', () => {
    const prompt = buildDynamicSystemPrompt({});

    expect(prompt).not.toContain('外部渠道安全策略');
  });
});

// info AC-06: 制品报告层始终注入
describe('制品报告层', () => {
  it('始终注入报告交付物提示', () => {
    const prompt = buildDynamicSystemPrompt({});

    expect(prompt).toContain('报告交付物');
    expect(prompt).toContain('report_artifacts');
  });
});

// info AC-07: 分层组合顺序
describe('分层组合顺序', () => {
  it('各层按 灵魂 -> 角色 -> 工作区 -> 运行时 -> 语言 -> 安全 -> 制品 顺序排列', () => {
    const prompt = buildDynamicSystemPrompt({
      agentInstructions: '角色层指令',
      cwd: '/workspace/path',
      runtimeHints: { nodePath: '/usr/bin/node' },
      uiLanguage: 'zh-CN',
      channelMode: true,
    });

    // info 校验各段落出现的先后顺序
    const soulIdx = prompt.indexOf(SOUL_PROMPT);
    const roleIdx = prompt.indexOf('角色层指令');
    const workspaceIdx = prompt.indexOf('当前工作区');
    const runtimeIdx = prompt.indexOf('运行时工具');
    const langIdx = prompt.indexOf('请使用中文回复');
    const securityIdx = prompt.indexOf('外部渠道安全策略');
    const artifactsIdx = prompt.indexOf('报告交付物');

    expect(soulIdx).toBeGreaterThanOrEqual(0);
    expect(roleIdx).toBeGreaterThan(soulIdx);
    expect(workspaceIdx).toBeGreaterThan(roleIdx);
    expect(runtimeIdx).toBeGreaterThan(workspaceIdx);
    expect(langIdx).toBeGreaterThan(runtimeIdx);
    expect(securityIdx).toBeGreaterThan(langIdx);
    expect(artifactsIdx).toBeGreaterThan(securityIdx);
  });
});

// info AC-08: resolveLanguageInstruction 独立测试
describe('resolveLanguageInstruction 语言解析', () => {
  // info 测试用例 1: 空字符串返回 undefined
  it('空字符串返回 undefined', () => {
    expect(resolveLanguageInstruction('')).toBeUndefined();
  });

  // info 测试用例 2: 精确匹配
  it('zh-CN 精确匹配返回中文指令', () => {
    expect(resolveLanguageInstruction('zh-CN')).toContain('中文');
  });

  // info 测试用例 3: 前缀匹配
  it('zh-Hans-SG 通过前缀匹配返回中文指令', () => {
    expect(resolveLanguageInstruction('zh-Hans-SG')).toContain('中文');
  });

  // info 测试用例 4: 未知语言返回 undefined
  it('未知语言返回 undefined', () => {
    expect(resolveLanguageInstruction('xx-XX')).toBeUndefined();
  });
});

// info AC-N13: 内置角色定义加载（loadBuiltinAgentDefinition）
describe('内置角色定义加载 N13', () => {
  // info 测试用例 1: undefined 入参返回 null
  it('undefined 入参返回 null', () => {
    expect(loadBuiltinAgentDefinition(undefined)).toBeNull();
  });

  // info 测试用例 2: 空字符串入参返回 null
  it('空字符串入参返回 null', () => {
    expect(loadBuiltinAgentDefinition('')).toBeNull();
  });

  // info 测试用例 3: default 角色返回非空定义
  it('default 角色返回非空定义', () => {
    const definition = loadBuiltinAgentDefinition('default');

    expect(definition).not.toBeNull();
    expect(definition).toContain('Plan 模式');
  });

  // info 测试用例 4: channel 角色返回频道专用指令
  it('channel 角色返回频道专用指令', () => {
    const definition = loadBuiltinAgentDefinition('channel');

    expect(definition).not.toBeNull();
    expect(definition).toContain('外部消息渠道');
    expect(definition).toContain('频道角色规则');
  });

  // info 测试用例 5: assistant 角色返回助手专用指令
  it('assistant 角色返回助手专用指令', () => {
    const definition = loadBuiltinAgentDefinition('assistant');

    expect(definition).not.toBeNull();
    expect(definition).toContain('私人智能助手');
    expect(definition).toContain('助手角色规则');
  });

  // info 测试用例 6: 未知角色返回 null
  it('未知角色返回 null', () => {
    expect(loadBuiltinAgentDefinition('non-existent-role')).toBeNull();
  });

  // info 测试用例 7: default 与 DEFAULT_ROLE_PROMPT 内容一致
  it('default 定义与无 builtinRole 的回退内容一致', () => {
    const withDefault = buildDynamicSystemPrompt({ builtinRole: 'default' });
    const withoutRole = buildDynamicSystemPrompt({});

    // info 二者角色层段落应完全相同
    expect(withDefault).toBe(withoutRole);
  });

  // info 测试用例 8: 无自定义指令时使用 channel 角色定义
  it('无 agentInstructions 且 builtinRole 为 channel 时注入频道角色定义', () => {
    const prompt = buildDynamicSystemPrompt({ builtinRole: 'channel' });

    expect(prompt).toContain('外部消息渠道');
    expect(prompt).toContain('频道角色规则');
    // info 频道角色定义不应包含默认 Plan 模式文本
    expect(prompt).not.toContain('你是一个 AI 编程助手');
  });

  // info 测试用例 9: agentInstructions 优先级高于 builtinRole
  it('agentInstructions 优先级高于 builtinAgentDefinition', () => {
    const instructions = '你是自定义测试助手。';
    const prompt = buildDynamicSystemPrompt({
      agentInstructions: instructions,
      builtinRole: 'channel',
    });

    // info 自定义指令应被注入
    expect(prompt).toContain(instructions);
    // info 频道角色定义不应出现（被自定义指令覆盖）
    expect(prompt).not.toContain('频道角色规则');
  });

  // info 测试用例 10: 未知 builtinRole 回退到默认模板
  it('未知 builtinRole 回退到默认 Plan 模式模板', () => {
    const prompt = buildDynamicSystemPrompt({ builtinRole: 'unknown-role' });

    expect(prompt).toContain('Plan 模式');
    expect(prompt).toContain('你是一个 AI 编程助手');
  });
});

// info AC-N14: 助手环境上下文注入
describe('助手环境上下文注入 N14', () => {
  // info 测试用例 1: 完整 assistantContext 注入所有字段
  it('完整 assistantContext 注入所有字段', () => {
    const prompt = buildDynamicSystemPrompt({
      assistantContext: {
        appVersion: '1.2.3',
        os: 'darwin 23.4.0',
        language: 'zh-CN',
        theme: 'dark',
        proxy: 'https://example.com',
        providerCount: 3,
        mcpCount: 2,
      },
    });

    expect(prompt).toContain('当前环境');
    expect(prompt).toContain('v1.2.3');
    expect(prompt).toContain('darwin 23.4.0');
    expect(prompt).toContain('zh-CN');
    expect(prompt).toContain('dark');
    expect(prompt).toContain('https://example.com');
    expect(prompt).toContain('已配置 Provider 数量: 3');
    expect(prompt).toContain('已配置 MCP 服务器数量: 2');
  });

  // info 测试用例 2: 空代理字符串显示未配置
  it('空代理字符串显示为未配置', () => {
    const prompt = buildDynamicSystemPrompt({
      assistantContext: { proxy: '' },
    });

    expect(prompt).toContain('代理: 未配置');
  });

  // info 测试用例 3: 仅提供部分字段只注入对应行
  it('仅提供 appVersion 和 os 只注入对应行', () => {
    const prompt = buildDynamicSystemPrompt({
      assistantContext: { appVersion: '0.1.0', os: 'win32' },
    });

    expect(prompt).toContain('v0.1.0');
    expect(prompt).toContain('win32');
    // info 未提供的字段不应出现
    expect(prompt).not.toContain('已配置 Provider');
    expect(prompt).not.toContain('已配置 MCP');
    expect(prompt).not.toContain('代理');
  });

  // info 测试用例 4: 空对象 assistantContext 不注入段落
  it('空对象 assistantContext 不包含当前环境段落', () => {
    const prompt = buildDynamicSystemPrompt({
      assistantContext: {},
    });

    expect(prompt).not.toContain('当前环境');
  });

  // info 测试用例 5: builtinRole 为 assistant 但无 assistantContext 不注入段落
  it('builtinRole 为 assistant 但未提供 assistantContext 不注入环境段落', () => {
    const prompt = buildDynamicSystemPrompt({
      builtinRole: 'assistant',
    });

    // info 角色定义应注入
    expect(prompt).toContain('私人智能助手');
    // info 但环境上下文段落应缺失
    expect(prompt).not.toContain('当前环境');
  });

  // info 测试用例 6: builtinRole 为 assistant 且提供 assistantContext 时注入
  it('builtinRole 为 assistant 且提供 assistantContext 时注入环境段落', () => {
    const prompt = buildDynamicSystemPrompt({
      builtinRole: 'assistant',
      assistantContext: { appVersion: '2.0.0' },
    });

    expect(prompt).toContain('私人智能助手');
    expect(prompt).toContain('当前环境');
    expect(prompt).toContain('v2.0.0');
  });

  // info 测试用例 7: 助手上下文层位于角色层之后、工作区层之前
  it('助手上下文层位于角色层之后、工作区层之前', () => {
    const prompt = buildDynamicSystemPrompt({
      builtinRole: 'assistant',
      assistantContext: { appVersion: '1.0.0' },
      cwd: '/home/test',
    });

    const roleIdx = prompt.indexOf('私人智能助手');
    const contextIdx = prompt.indexOf('当前环境');
    // info 使用「当前工作目录」定位工作区段落,避免与 assistant 角色定义中的「当前工作区预置了以下资源」冲突
    const workspaceIdx = prompt.indexOf('当前工作目录');

    expect(roleIdx).toBeGreaterThanOrEqual(0);
    expect(contextIdx).toBeGreaterThan(roleIdx);
    expect(workspaceIdx).toBeGreaterThan(contextIdx);
  });

  // info 测试用例 8: 非 assistant 角色显式传入 assistantContext 也会注入
  it('非 assistant 角色显式传入 assistantContext 也会注入', () => {
    const prompt = buildDynamicSystemPrompt({
      builtinRole: 'default',
      assistantContext: { appVersion: '1.5.0' },
    });

    // info 默认角色定义存在
    expect(prompt).toContain('Plan 模式');
    // info 环境上下文也注入
    expect(prompt).toContain('当前环境');
    expect(prompt).toContain('v1.5.0');
  });
});

// info AC-09: 完整输入组合
describe('完整输入组合', () => {
  it('所有字段同时提供时生成完整分层提示词', () => {
    const input: PromptBuilderInput = {
      agentInstructions: '你是测试助手。',
      cwd: '/test/cwd',
      uiLanguage: 'ja',
      channelMode: true,
      runtimeHints: { bunPath: '/opt/bun', uvPath: '/opt/uv' },
    };

    const prompt = buildDynamicSystemPrompt(input);

    // info 灵魂层（首段）
    expect(prompt.startsWith(SOUL_PROMPT)).toBe(true);
    // info 角色层
    expect(prompt).toContain('你是测试助手。');
    // info 工作区层
    expect(prompt).toContain('/test/cwd');
    // info 运行时层
    expect(prompt).toContain('/opt/bun');
    expect(prompt).toContain('/opt/uv');
    // info 语言层
    expect(prompt).toContain('日本語');
    // info 安全层
    expect(prompt).toContain('外部渠道安全策略');
    // info 制品层
    expect(prompt).toContain('报告交付物');
  });
});

// info AC-17: loadWorkspaceMemoryFiles 工作区记忆文件加载
describe('loadWorkspaceMemoryFiles 工作区记忆加载 AC-17', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-memory-prompt-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // info 测试用例 1: 读取 SOUL.md/USER.md/FACT.md 三个文件
  it('读取 SOUL.md USER.md FACT.md 三个文件', async () => {
    fs.writeFileSync(path.join(tmpDir, 'SOUL.md'), '# 人格\n\n友好助手');
    fs.writeFileSync(path.join(tmpDir, 'USER.md'), '# 用户\n\n张三');
    const memoryDir = path.join(tmpDir, 'memory');
    fs.mkdirSync(memoryDir, { recursive: true });
    fs.writeFileSync(path.join(memoryDir, 'FACT.md'), '# 知识\n\n项目使用 TypeScript');

    const files = await loadWorkspaceMemoryFiles(tmpDir);

    expect(files).not.toBeNull();
    expect(files!.soul).toContain('友好助手');
    expect(files!.user).toContain('张三');
    expect(files!.facts).toContain('TypeScript');
  });

  // info 测试用例 2: 大小写不敏感匹配
  it('大小写不敏感匹配文件名', async () => {
    fs.writeFileSync(path.join(tmpDir, 'soul.md'), '# 人格小写');
    const files = await loadWorkspaceMemoryFiles(tmpDir);

    expect(files).not.toBeNull();
    expect(files!.soul).toContain('人格小写');
  });

  // info 测试用例 3: 仅部分文件存在时返回部分内容
  it('仅 SOUL.md 存在时返回部分内容', async () => {
    fs.writeFileSync(path.join(tmpDir, 'SOUL.md'), '# 仅人格');
    const files = await loadWorkspaceMemoryFiles(tmpDir);

    expect(files).not.toBeNull();
    expect(files!.soul).toContain('仅人格');
    expect(files!.user).toBeUndefined();
    expect(files!.facts).toBeUndefined();
  });

  // info 测试用例 4: 所有文件都不存在时返回 null
  it('所有文件都不存在时返回 null', async () => {
    const files = await loadWorkspaceMemoryFiles(tmpDir);

    expect(files).toBeNull();
  });

  // info 测试用例 5: 空字符串工作区路径返回 null
  it('空字符串工作区路径返回 null', async () => {
    const files = await loadWorkspaceMemoryFiles('');

    expect(files).toBeNull();
  });

  // info 测试用例 6: 空内容文件视为不存在
  it('空内容文件视为不存在', async () => {
    fs.writeFileSync(path.join(tmpDir, 'SOUL.md'), '   \n  \n');
    const files = await loadWorkspaceMemoryFiles(tmpDir);

    expect(files).toBeNull();
  });
});

// info AC-18: buildDynamicSystemPrompt 注入 workspaceMemory
describe('workspaceMemory 注入 AC-18', () => {
  // info 测试用例 1: 提供 workspaceMemory 时注入工作区记忆段落
  it('提供 workspaceMemory 时注入工作区记忆段落', () => {
    const memory: WorkspaceMemoryFiles = {
      soul: '# 人格定义',
      user: '# 用户画像',
      facts: '# 持久知识',
    };
    const prompt = buildDynamicSystemPrompt({ workspaceMemory: memory });

    expect(prompt).toContain('工作区记忆');
    expect(prompt).toContain('<soul>');
    expect(prompt).toContain('人格定义');
    expect(prompt).toContain('<user>');
    expect(prompt).toContain('用户画像');
    expect(prompt).toContain('<facts>');
    expect(prompt).toContain('持久知识');
  });

  // info 测试用例 2: 仅提供部分字段时只注入对应分区
  it('仅提供 soul 时只注入 soul 分区', () => {
    const prompt = buildDynamicSystemPrompt({
      workspaceMemory: { soul: '# 仅人格' },
    });

    expect(prompt).toContain('<soul>');
    expect(prompt).toContain('仅人格');
    expect(prompt).not.toContain('<user>');
    expect(prompt).not.toContain('<facts>');
  });

  // info 测试用例 3: 空对象 workspaceMemory 不注入段落
  it('空对象 workspaceMemory 不包含工作区记忆段落', () => {
    const prompt = buildDynamicSystemPrompt({ workspaceMemory: {} });

    expect(prompt).not.toContain('工作区记忆');
  });

  // info 测试用例 4: 不提供 workspaceMemory 时不注入段落
  it('不提供 workspaceMemory 时不包含工作区记忆段落', () => {
    const prompt = buildDynamicSystemPrompt({});

    expect(prompt).not.toContain('工作区记忆');
  });

  // info 测试用例 5: workspaceMemory 位于 memories 之后、bootstrap 之前
  it('workspaceMemory 位于 memories 之后、bootstrap 之前', () => {
    const prompt = buildDynamicSystemPrompt({
      memories: ['长期记忆条目'],
      workspaceMemory: { soul: '# 人格' },
      isBootstrap: true,
    });

    const memoriesIdx = prompt.indexOf('长期记忆');
    const workspaceMemoryIdx = prompt.indexOf('工作区记忆');
    const bootstrapIdx = prompt.indexOf('首次启动引导');

    expect(memoriesIdx).toBeGreaterThanOrEqual(0);
    expect(workspaceMemoryIdx).toBeGreaterThan(memoriesIdx);
    expect(bootstrapIdx).toBeGreaterThan(workspaceMemoryIdx);
  });
});

// info AC-10: workspace system.md 注入
describe('workspace system.md 注入 AC-10', () => {
  // info 测试用例 1: 提供 workspaceSystemMd 时注入到工作区层之后
  it('提供 workspaceSystemMd 时注入到提示词中', () => {
    const systemMd = '## 工作区规范\n\n所有提交必须通过 prettier 格式化。';
    const prompt = buildDynamicSystemPrompt({ workspaceSystemMd: systemMd });

    expect(prompt).toContain(systemMd);
  });

  // info 测试用例 2: workspaceSystemMd 位于工作区层（cwd）之后、运行时层之前
  it('workspaceSystemMd 位于 cwd 段落之后、运行时层之前', () => {
    const prompt = buildDynamicSystemPrompt({
      cwd: '/home/user/project',
      workspaceSystemMd: '## 工作区自定义规范',
      runtimeHints: { nodePath: '/usr/bin/node' },
    });

    const workspaceCwdIdx = prompt.indexOf('当前工作区');
    const systemMdIdx = prompt.indexOf('## 工作区自定义规范');
    const runtimeIdx = prompt.indexOf('运行时工具');

    expect(workspaceCwdIdx).toBeGreaterThanOrEqual(0);
    expect(systemMdIdx).toBeGreaterThan(workspaceCwdIdx);
    expect(runtimeIdx).toBeGreaterThan(systemMdIdx);
  });

  // info 测试用例 3: 空字符串 workspaceSystemMd 不注入
  it('空字符串 workspaceSystemMd 不注入段落', () => {
    const prompt = buildDynamicSystemPrompt({ workspaceSystemMd: '' });

    // info 空字符串视为 falsy，不应注入
    expect(prompt).not.toContain('workspaceSystemMd');
  });

  // info 测试用例 4: 不提供 workspaceSystemMd 时不影响现有行为
  it('不提供 workspaceSystemMd 时正常生成提示词', () => {
    const prompt = buildDynamicSystemPrompt({ cwd: '/test' });

    expect(prompt).toContain('当前工作区');
    expect(prompt).toContain('/test');
  });
});

// info AC-11: memories 注入
describe('memories 注入 AC-11', () => {
  // info 测试用例 1: 提供 memories 时注入为独立分区
  it('提供 memories 时注入长期记忆段落', () => {
    const memories = ['用户偏好使用 TypeScript', '项目采用 pnpm 作为包管理器'];
    const prompt = buildDynamicSystemPrompt({ memories });

    expect(prompt).toContain('长期记忆');
    expect(prompt).toContain('用户偏好使用 TypeScript');
    expect(prompt).toContain('项目采用 pnpm 作为包管理器');
    // info 每条记忆用 <memory> 标签包裹
    expect(prompt).toContain('<memory>');
    expect(prompt).toContain('</memory>');
  });

  // info 测试用例 2: memories 位于安全层之后、制品层之前
  it('memories 位于安全层之后、制品层之前', () => {
    const prompt = buildDynamicSystemPrompt({
      channelMode: true,
      memories: ['记忆条目'],
    });

    const securityIdx = prompt.indexOf('外部渠道安全策略');
    const memoriesIdx = prompt.indexOf('长期记忆');
    const artifactsIdx = prompt.indexOf('报告交付物');

    expect(securityIdx).toBeGreaterThanOrEqual(0);
    expect(memoriesIdx).toBeGreaterThan(securityIdx);
    expect(artifactsIdx).toBeGreaterThan(memoriesIdx);
  });

  // info 测试用例 3: 空数组 memories 不注入段落
  it('空数组 memories 不包含长期记忆段落', () => {
    const prompt = buildDynamicSystemPrompt({ memories: [] });

    expect(prompt).not.toContain('长期记忆');
  });

  // info 测试用例 4: 仅包含空字符串的 memories 不注入段落
  it('仅包含空字符串的 memories 不注入段落', () => {
    const prompt = buildDynamicSystemPrompt({ memories: ['   ', ''] });

    expect(prompt).not.toContain('长期记忆');
  });

  // info 测试用例 5: 单条 memory 正确包裹
  it('单条 memory 用 memory 标签包裹', () => {
    const prompt = buildDynamicSystemPrompt({ memories: ['单条记忆内容'] });

    expect(prompt).toContain('<memory>\n单条记忆内容\n</memory>');
  });
});

// info AC-12: bootstrap 检测
describe('bootstrap 检测 AC-12', () => {
  // info 测试用例 1: isBootstrap 为 true 时注入引导提示
  it('isBootstrap 为 true 时注入首次启动引导', () => {
    const prompt = buildDynamicSystemPrompt({ isBootstrap: true });

    expect(prompt).toContain('首次启动引导');
    expect(prompt).toContain('SOUL.md');
    expect(prompt).toContain('USER.md');
  });

  // info 测试用例 2: isBootstrap 为 false 时不注入引导
  it('isBootstrap 为 false 时不包含引导段落', () => {
    const prompt = buildDynamicSystemPrompt({ isBootstrap: false });

    expect(prompt).not.toContain('首次启动引导');
  });

  // info 测试用例 3: 不提供 isBootstrap 时不注入引导
  it('不提供 isBootstrap 时不包含引导段落', () => {
    const prompt = buildDynamicSystemPrompt({});

    expect(prompt).not.toContain('首次启动引导');
  });

  // info 测试用例 4: bootstrap 位于 memories 之后、制品层之前
  it('bootstrap 位于 memories 之后、制品层之前', () => {
    const prompt = buildDynamicSystemPrompt({
      memories: ['历史记忆'],
      isBootstrap: true,
    });

    const memoriesIdx = prompt.indexOf('长期记忆');
    const bootstrapIdx = prompt.indexOf('首次启动引导');
    const artifactsIdx = prompt.indexOf('报告交付物');

    expect(memoriesIdx).toBeGreaterThanOrEqual(0);
    expect(bootstrapIdx).toBeGreaterThan(memoriesIdx);
    expect(artifactsIdx).toBeGreaterThan(bootstrapIdx);
  });

  // info 测试用例 5: 注入的 bootstrap 内容与 BOOTSTRAP_PROMPT 常量一致
  it('注入的 bootstrap 内容与 BOOTSTRAP_PROMPT 常量一致', () => {
    const prompt = buildDynamicSystemPrompt({ isBootstrap: true });

    expect(prompt).toContain(BOOTSTRAP_PROMPT);
  });
});

// info AC-13: 工具引导合成
describe('工具引导合成 AC-13', () => {
  // info 测试用例 1: 提供可用工具列表时注入工具引导段落
  it('提供 availableTools 时注入工具使用引导段落', () => {
    const prompt = buildDynamicSystemPrompt({
      availableTools: ['read_file', 'write_file', 'execute_command'],
    });

    expect(prompt).toContain('工具使用引导');
    expect(prompt).toContain('read_file');
    expect(prompt).toContain('write_file');
    expect(prompt).toContain('execute_command');
  });

  // info 测试用例 2: 工具引导位于运行时层之后、语言层之前
  it('工具引导位于运行时层之后、语言层之前', () => {
    const prompt = buildDynamicSystemPrompt({
      runtimeHints: { nodePath: '/usr/bin/node' },
      availableTools: ['search_tool'],
      uiLanguage: 'zh-CN',
    });

    const runtimeIdx = prompt.indexOf('运行时工具');
    const toolGuidanceIdx = prompt.indexOf('工具使用引导');
    const langIdx = prompt.indexOf('请使用中文回复');

    expect(runtimeIdx).toBeGreaterThanOrEqual(0);
    expect(toolGuidanceIdx).toBeGreaterThan(runtimeIdx);
    expect(langIdx).toBeGreaterThan(toolGuidanceIdx);
  });

  // info 测试用例 3: 空数组 availableTools 不注入段落
  it('空数组 availableTools 不包含工具使用引导段落', () => {
    const prompt = buildDynamicSystemPrompt({ availableTools: [] });

    expect(prompt).not.toContain('工具使用引导');
  });

  // info 测试用例 4: 不提供 availableTools 时不注入段落
  it('不提供 availableTools 不包含工具使用引导段落', () => {
    const prompt = buildDynamicSystemPrompt({});

    expect(prompt).not.toContain('工具使用引导');
  });

  // info 测试用例 5: 单个工具正确列出
  it('单个工具正确列出', () => {
    const prompt = buildDynamicSystemPrompt({ availableTools: ['only_tool'] });

    expect(prompt).toContain('- `only_tool`');
  });
});

// info AC-14: loadWorkspaceSystemMd 辅助函数
describe('loadWorkspaceSystemMd 辅助函数 AC-14', () => {
  // info 临时目录句柄，每个测试用例独立创建
  let tmpDir: string;

  beforeEach(() => {
    // info 创建独立临时目录，避免测试间相互污染
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prompt-builder-test-'));
  });

  afterEach(() => {
    // info 递归删除临时目录
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // info 测试用例 1: 文件存在时返回修剪后的内容
  it('system.md 存在时返回修剪后的内容', () => {
    const claudeDir = path.join(tmpDir, '.claude');
    fs.mkdirSync(claudeDir, { recursive: true });
    const systemMdPath = path.join(claudeDir, 'system.md');
    fs.writeFileSync(systemMdPath, '  ## 工作区规范\n\n提交前运行测试。  \n');

    const content = loadWorkspaceSystemMd(tmpDir);

    expect(content).toBe('## 工作区规范\n\n提交前运行测试。');
  });

  // info 测试用例 2: 文件不存在时返回 null
  it('system.md 不存在时返回 null', () => {
    const content = loadWorkspaceSystemMd(tmpDir);

    expect(content).toBeNull();
  });

  // info 测试用例 3: 空文件返回 null
  it('空文件返回 null', () => {
    const claudeDir = path.join(tmpDir, '.claude');
    fs.mkdirSync(claudeDir, { recursive: true });
    const systemMdPath = path.join(claudeDir, 'system.md');
    fs.writeFileSync(systemMdPath, '   \n  \n');

    const content = loadWorkspaceSystemMd(tmpDir);

    expect(content).toBeNull();
  });

  // info 测试用例 4: 空字符串 cwd 返回 null
  it('空字符串 cwd 返回 null', () => {
    const content = loadWorkspaceSystemMd('');

    expect(content).toBeNull();
  });

  // info 测试用例 5: .claude 目录不存在时返回 null（容错）
  it('.claude 目录不存在时返回 null', () => {
    const content = loadWorkspaceSystemMd(tmpDir);

    expect(content).toBeNull();
  });

  // info 测试用例 6: 集成测试 - loadWorkspaceSystemMd 结果可注入 buildDynamicSystemPrompt
  it('loadWorkspaceSystemMd 结果可注入 buildDynamicSystemPrompt', () => {
    const claudeDir = path.join(tmpDir, '.claude');
    fs.mkdirSync(claudeDir, { recursive: true });
    const systemMdPath = path.join(claudeDir, 'system.md');
    fs.writeFileSync(systemMdPath, '## 集成测试规范\n\n所有变更需通过 CI。');

    const systemMd = loadWorkspaceSystemMd(tmpDir);
    expect(systemMd).not.toBeNull();

    const prompt = buildDynamicSystemPrompt({ cwd: tmpDir, workspaceSystemMd: systemMd! });

    expect(prompt).toContain('集成测试规范');
    expect(prompt).toContain('所有变更需通过 CI');
  });
});

// info AC-15: 完整新分层顺序验证
describe('完整新分层顺序 AC-15', () => {
  it('所有层启用时按 SOUL->角色->助手上下文->工作区->system.md->运行时->工具引导->语言->安全->memories->bootstrap->制品 顺序', () => {
    const prompt = buildDynamicSystemPrompt({
      builtinRole: 'assistant',
      assistantContext: { appVersion: '1.0.0' },
      cwd: '/workspace/path',
      workspaceSystemMd: '## 工作区 system.md 自定义内容',
      runtimeHints: { nodePath: '/usr/bin/node' },
      availableTools: ['search_tool'],
      uiLanguage: 'zh-CN',
      channelMode: true,
      memories: ['持久记忆条目'],
      isBootstrap: true,
    });

    // info 校验各段落出现的先后顺序
    const soulIdx = prompt.indexOf(SOUL_PROMPT);
    const roleIdx = prompt.indexOf('私人智能助手');
    const assistantCtxIdx = prompt.indexOf('当前环境');
    // info 使用「当前工作目录」定位工作区段落,避免与 assistant 角色定义中的「当前工作区预置了以下资源」冲突
    const workspaceCwdIdx = prompt.indexOf('当前工作目录');
    const systemMdIdx = prompt.indexOf('## 工作区 system.md 自定义内容');
    const runtimeIdx = prompt.indexOf('运行时工具');
    const toolGuidanceIdx = prompt.indexOf('工具使用引导');
    const langIdx = prompt.indexOf('请使用中文回复');
    const securityIdx = prompt.indexOf('外部渠道安全策略');
    const memoriesIdx = prompt.indexOf('长期记忆');
    const bootstrapIdx = prompt.indexOf('首次启动引导');
    const artifactsIdx = prompt.indexOf('报告交付物');

    // info 逐层断言顺序递增
    expect(soulIdx).toBeGreaterThanOrEqual(0);
    expect(roleIdx).toBeGreaterThan(soulIdx);
    expect(assistantCtxIdx).toBeGreaterThan(roleIdx);
    expect(workspaceCwdIdx).toBeGreaterThan(assistantCtxIdx);
    expect(systemMdIdx).toBeGreaterThan(workspaceCwdIdx);
    expect(runtimeIdx).toBeGreaterThan(systemMdIdx);
    expect(toolGuidanceIdx).toBeGreaterThan(runtimeIdx);
    expect(langIdx).toBeGreaterThan(toolGuidanceIdx);
    expect(securityIdx).toBeGreaterThan(langIdx);
    expect(memoriesIdx).toBeGreaterThan(securityIdx);
    expect(bootstrapIdx).toBeGreaterThan(memoriesIdx);
    expect(artifactsIdx).toBeGreaterThan(bootstrapIdx);
  });
});

// info AC-16: 所有新字段同时提供的完整组合
describe('新字段完整组合 AC-16', () => {
  it('所有新字段同时提供时生成完整分层提示词', () => {
    const input: PromptBuilderInput = {
      agentInstructions: '你是增强测试助手。',
      cwd: '/enhanced/cwd',
      workspaceSystemMd: '## 工作区增强规范',
      runtimeHints: { nodePath: '/usr/bin/node' },
      availableTools: ['tool_a', 'tool_b'],
      uiLanguage: 'en-US',
      channelMode: true,
      memories: ['记忆一', '记忆二'],
      isBootstrap: true,
    };

    const prompt = buildDynamicSystemPrompt(input);

    // info 灵魂层（首段）
    expect(prompt.startsWith(SOUL_PROMPT)).toBe(true);
    // info 角色层
    expect(prompt).toContain('你是增强测试助手。');
    // info 工作区 cwd 层
    expect(prompt).toContain('/enhanced/cwd');
    // info 工作区 system.md 层
    expect(prompt).toContain('## 工作区增强规范');
    // info 运行时层
    expect(prompt).toContain('/usr/bin/node');
    // info 工具引导层
    expect(prompt).toContain('工具使用引导');
    expect(prompt).toContain('tool_a');
    expect(prompt).toContain('tool_b');
    // info 语言层
    expect(prompt).toContain('Please respond in English');
    // info 安全层
    expect(prompt).toContain('外部渠道安全策略');
    // info memories 层
    expect(prompt).toContain('长期记忆');
    expect(prompt).toContain('记忆一');
    expect(prompt).toContain('记忆二');
    // info bootstrap 层
    expect(prompt).toContain('首次启动引导');
    // info 制品层
    expect(prompt).toContain('报告交付物');
  });
});

// info P1-5: skill-creator 内置角色定义
describe('P1-5 skill-creator 内置角色定义', () => {
  // info 测试用例 1: loadBuiltinAgentDefinition 返回 skill-creator 定义
  it('loadBuiltinAgentDefinition 返回 skill-creator 非空定义', () => {
    const definition = loadBuiltinAgentDefinition('skill-creator');

    expect(definition).not.toBeNull();
    expect(definition).toContain('技能创建专家');
  });

  // info 测试用例 2: skill-creator 定义包含技能文件结构规范
  it('skill-creator 定义包含技能文件结构规范', () => {
    const definition = loadBuiltinAgentDefinition('skill-creator');

    expect(definition).toContain('frontmatter');
    expect(definition).toContain('allowed-tools');
    expect(definition).toContain('SKILL.md');
  });

  // info 测试用例 3: skill-creator 定义包含创建流程
  it('skill-creator 定义包含创建流程', () => {
    const definition = loadBuiltinAgentDefinition('skill-creator');

    expect(definition).toContain('创建流程');
    expect(definition).toContain('.claude/skills/');
  });

  // info 测试用例 4: skill-creator 定义包含质量标准
  it('skill-creator 定义包含质量标准', () => {
    const definition = loadBuiltinAgentDefinition('skill-creator');

    expect(definition).toContain('质量标准');
    expect(definition).toContain('description');
  });

  // info 测试用例 5: builtinRole 为 skill-creator 时注入角色定义
  it('builtinRole 为 skill-creator 时注入角色定义到提示词', () => {
    const prompt = buildDynamicSystemPrompt({ builtinRole: 'skill-creator' });

    expect(prompt).toContain('技能创建专家');
    expect(prompt).toContain('SKILL.md');
    // info 不应包含默认 Plan 模式文本
    expect(prompt).not.toContain('你是一个 AI 编程助手');
  });
});

// info P1-5: assistant 角色工作区资源配置说明
describe('P1-5 assistant 角色工作区资源配置', () => {
  // info 测试用例 1: assistant 定义包含工作区资源配置段落
  it('assistant 定义包含工作区资源配置段落', () => {
    const definition = loadBuiltinAgentDefinition('assistant');

    expect(definition).not.toBeNull();
    expect(definition).toContain('工作区资源配置');
  });

  // info 测试用例 2: assistant 定义提到 .claude/skills/ 目录
  it('assistant 定义提到 .claude/skills/ 目录', () => {
    const definition = loadBuiltinAgentDefinition('assistant');

    expect(definition).toContain('.claude/skills/');
  });

  // info 测试用例 3: assistant 定义提到 .claude/plugins.json
  it('assistant 定义提到 .claude/plugins.json', () => {
    const definition = loadBuiltinAgentDefinition('assistant');

    expect(definition).toContain('.claude/plugins.json');
  });

  // info 测试用例 4: assistant 定义提到 SOUL.md 和 USER.md
  it('assistant 定义提到 SOUL.md 和 USER.md', () => {
    const definition = loadBuiltinAgentDefinition('assistant');

    expect(definition).toContain('SOUL.md');
    expect(definition).toContain('USER.md');
  });

  // info 测试用例 5: assistant 角色提示词包含工作区资源配置
  it('builtinRole 为 assistant 时提示词包含工作区资源配置', () => {
    const prompt = buildDynamicSystemPrompt({ builtinRole: 'assistant' });

    expect(prompt).toContain('工作区资源配置');
    expect(prompt).toContain('.claude/skills/');
  });
});

// info P1-7: shouldRunBootstrap 首次启动引导检测
describe('P1-7 shouldRunBootstrap 首次启动引导检测', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bootstrap-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // info 测试用例 1: bootstrap_completed=true 时返回 false（已完成）
  it('bootstrap_completed=true 时返回 false', async () => {
    const config: BootstrapConfig = { bootstrap_completed: true };
    const result = await shouldRunBootstrap(tmpDir, config, false);

    expect(result).toBe(false);
  });

  // info 测试用例 2: bootstrap_completed=false 时返回 true（显式重置）
  it('bootstrap_completed=false 时返回 true', async () => {
    const config: BootstrapConfig = { bootstrap_completed: false };
    const result = await shouldRunBootstrap(tmpDir, config, false);

    expect(result).toBe(true);
  });

  // info 测试用例 3: bootstrap_completed=false 覆盖 hasUserInstructions 跳过
  it('bootstrap_completed=false 覆盖 hasUserInstructions 跳过逻辑', async () => {
    const config: BootstrapConfig = { bootstrap_completed: false };
    const result = await shouldRunBootstrap(tmpDir, config, true);

    // info 显式重置优先级高于用户指令跳过
    expect(result).toBe(true);
  });

  // info 测试用例 4: 有用户指令时返回 false
  it('有用户指令时返回 false', async () => {
    const result = await shouldRunBootstrap(tmpDir, undefined, true);

    expect(result).toBe(false);
  });

  // info 测试用例 5: 无 config 无指令无 SOUL.md 时返回 true（默认运行）
  it('无 config 无指令无 SOUL.md 时返回 true', async () => {
    const result = await shouldRunBootstrap(tmpDir, undefined, false);

    expect(result).toBe(true);
  });

  // info 测试用例 6: SOUL.md 有超过阈值的实质内容时返回 false
  it('SOUL.md 有超过阈值的实质内容时返回 false', async () => {
    // info 写入超过阈值的实质内容（非标题、非引用）
    const longContent = '# 人格定义\n\n' + 'A'.repeat(SOUL_CONTENT_THRESHOLD + 10);
    fs.writeFileSync(path.join(tmpDir, 'SOUL.md'), longContent);

    const result = await shouldRunBootstrap(tmpDir, undefined, false);

    expect(result).toBe(false);
  });

  // info 测试用例 7: SOUL.md 内容不足阈值时返回 true
  it('SOUL.md 内容不足阈值时返回 true', async () => {
    // info 仅写入标题，实质内容不足阈值
    fs.writeFileSync(path.join(tmpDir, 'SOUL.md'), '# 人格\n\n短内容');

    const result = await shouldRunBootstrap(tmpDir, undefined, false);

    expect(result).toBe(true);
  });

  // info 测试用例 8: SOUL.md 仅有模板标题和引用时返回 true
  it('SOUL.md 仅有模板标题和引用时返回 true', async () => {
    // info 标题和引用行会被剥离，实质内容为空
    const templateContent = '# 人格模板\n\n> 这是一个模板\n> 请填充内容';
    fs.writeFileSync(path.join(tmpDir, 'SOUL.md'), templateContent);

    const result = await shouldRunBootstrap(tmpDir, undefined, false);

    expect(result).toBe(true);
  });

  // info 测试用例 9: 空工作区路径时按 config 和指令决策
  it('空工作区路径时按 config 和指令决策', async () => {
    // info 无 SOUL.md 可检查，bootstrap_completed 未设置，无指令 -> true
    const result = await shouldRunBootstrap('', undefined, false);
    expect(result).toBe(true);

    // info 无 SOUL.md 可检查，但有指令 -> false
    const result2 = await shouldRunBootstrap('', undefined, true);
    expect(result2).toBe(false);
  });
});

// info P1-7: buildDynamicSystemPromptWithBootstrap 自主判断引导注入
describe('P1-7 buildDynamicSystemPromptWithBootstrap 自主判断', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bootstrap-prompt-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // info 测试用例 1: bootstrap_completed=true 时不注入引导
  it('bootstrap_completed=true 时不注入引导', async () => {
    const prompt = await buildDynamicSystemPromptWithBootstrap({
      cwd: tmpDir,
      bootstrapConfig: { bootstrap_completed: true },
    });

    expect(prompt).not.toContain('首次启动引导');
  });

  // info 测试用例 2: 默认（无 config 无指令无 SOUL.md）时注入引导
  it('默认情况下注入首次启动引导', async () => {
    const prompt = await buildDynamicSystemPromptWithBootstrap({
      cwd: tmpDir,
    });

    expect(prompt).toContain('首次启动引导');
    expect(prompt).toContain(BOOTSTRAP_PROMPT);
  });

  // info 测试用例 3: 有用户自定义指令时不注入引导
  it('有用户自定义指令时不注入引导', async () => {
    const prompt = await buildDynamicSystemPromptWithBootstrap({
      cwd: tmpDir,
      agentInstructions: '你是自定义助手。',
    });

    expect(prompt).toContain('你是自定义助手。');
    expect(prompt).not.toContain('首次启动引导');
  });

  // info 测试用例 4: bootstrap_completed=false 时强制注入引导
  it('bootstrap_completed=false 时强制注入引导', async () => {
    const prompt = await buildDynamicSystemPromptWithBootstrap({
      cwd: tmpDir,
      agentInstructions: '你是自定义助手。',
      bootstrapConfig: { bootstrap_completed: false },
    });

    // info 显式重置覆盖指令跳过，注入引导
    expect(prompt).toContain('首次启动引导');
  });

  // info 测试用例 5: 显式 isBootstrap=true 时注入引导（向后兼容）
  it('显式 isBootstrap=true 时注入引导（向后兼容）', async () => {
    const prompt = await buildDynamicSystemPromptWithBootstrap({
      cwd: tmpDir,
      isBootstrap: true,
      bootstrapConfig: { bootstrap_completed: true },
    });

    // info 显式 isBootstrap=true 覆盖自主判断
    expect(prompt).toContain('首次启动引导');
  });

  // info 测试用例 6: SOUL.md 有实质内容时不注入引导
  it('SOUL.md 有实质内容时不注入引导', async () => {
    const longContent = '# 人格\n\n' + 'B'.repeat(SOUL_CONTENT_THRESHOLD + 10);
    fs.writeFileSync(path.join(tmpDir, 'SOUL.md'), longContent);

    const prompt = await buildDynamicSystemPromptWithBootstrap({
      cwd: tmpDir,
    });

    expect(prompt).not.toContain('首次启动引导');
  });
});

// info P1-C: PromptFileCache 文件读取缓存层
// info 验证基于 mtime 的缓存失效机制，避免重复 IO
describe('P1-C PromptFileCache 文件读取缓存', () => {
  // info 临时目录与缓存实例，每个用例独立
  let tmpDir: string;
  let cache: PromptFileCache;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'p1c-cache-test-'));
    cache = new PromptFileCache();
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // info 测试用例 1: 首次读取返回修剪后的文件内容
  it('首次读取返回修剪后的文件内容', async () => {
    const filePath = path.join(tmpDir, 'test.md');
    fs.writeFileSync(filePath, '  缓存内容  \n');

    const content = await cache.read(filePath);

    expect(content).toBe('缓存内容');
  });

  // info 测试用例 2: 第二次读取命中缓存,不触发文件读取 IO
  it('第二次读取命中缓存不触发 readFile IO', async () => {
    const filePath = path.join(tmpDir, 'test.md');
    fs.writeFileSync(filePath, '缓存内容');

    const readSpy = jest.spyOn(fs.promises, 'readFile');

    await cache.read(filePath);
    await cache.read(filePath);

    // info readFile 仅在首次未命中缓存时调用一次
    expect(readSpy).toHaveBeenCalledTimes(1);
    readSpy.mockRestore();
  });

  // info 测试用例 3: mtime 变化后重新读取文件
  it('mtime 变化后重新读取文件内容', async () => {
    const filePath = path.join(tmpDir, 'test.md');
    fs.writeFileSync(filePath, '旧内容');

    await cache.read(filePath);

    // info 修改文件内容并设置未来时间戳确保 mtime 变化
    fs.writeFileSync(filePath, '新内容');
    const futureTime = (Date.now() / 1000) + 10;
    fs.utimesSync(filePath, futureTime, futureTime);

    const content = await cache.read(filePath);

    expect(content).toBe('新内容');
  });

  // info 测试用例 4: 文件不存在时返回 null
  it('文件不存在时返回 null', async () => {
    const content = await cache.read(path.join(tmpDir, 'no-exist.md'));

    expect(content).toBeNull();
  });

  // info 测试用例 5: 空内容文件返回 null 且不缓存
  it('空内容文件返回 null', async () => {
    const filePath = path.join(tmpDir, 'empty.md');
    fs.writeFileSync(filePath, '   \n  \n');

    const content = await cache.read(filePath);

    expect(content).toBeNull();
  });

  // info 测试用例 6: clear 方法清空缓存后重新读取
  it('clear 方法清空缓存后重新触发 IO', async () => {
    const filePath = path.join(tmpDir, 'test.md');
    fs.writeFileSync(filePath, '缓存内容');

    await cache.read(filePath);
    cache.clear();

    const readSpy = jest.spyOn(fs.promises, 'readFile');
    await cache.read(filePath);

    // info 清空后重新读取应触发 IO
    expect(readSpy).toHaveBeenCalledTimes(1);
    readSpy.mockRestore();
  });

  // info 测试用例 7: readSync 同步读取带缓存
  it('readSync 同步读取首次返回内容,第二次命中缓存', () => {
    const filePath = path.join(tmpDir, 'sync.md');
    fs.writeFileSync(filePath, '同步内容');

    const content1 = cache.readSync(filePath);
    expect(content1).toBe('同步内容');

    // info 第二次读取应返回相同内容（缓存命中）
    const content2 = cache.readSync(filePath);
    expect(content2).toBe('同步内容');
  });

  // info 测试用例 8: readSync 文件不存在返回 null
  it('readSync 文件不存在返回 null', () => {
    const content = cache.readSync(path.join(tmpDir, 'no-exist.md'));

    expect(content).toBeNull();
  });

  // info 测试用例 9: 同一实例异步与同步共享缓存
  it('同一实例异步读取后同步读取命中同一缓存', async () => {
    const filePath = path.join(tmpDir, 'shared.md');
    fs.writeFileSync(filePath, '共享内容');

    await cache.read(filePath);

    // info 异步读取后同步读取应返回相同内容（共享缓存）
    const content = cache.readSync(filePath);
    expect(content).toBe('共享内容');
  });
});

// info P1-C: 模块级 promptFileCache 单例集成测试
// info 验证 loadWorkspaceSystemMd 与 loadWorkspaceMemoryFiles 复用缓存
describe('P1-C 模块级缓存单例集成', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'p1c-integration-'));
    // info 清理模块级缓存,避免测试间相互污染
    promptFileCache.clear();
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    promptFileCache.clear();
  });

  // info 测试用例 1: loadWorkspaceSystemMd 重复调用命中缓存
  it('loadWorkspaceSystemMd 重复调用第二次返回相同内容', () => {
    const claudeDir = path.join(tmpDir, '.claude');
    fs.mkdirSync(claudeDir, { recursive: true });
    const systemMdPath = path.join(claudeDir, 'system.md');
    fs.writeFileSync(systemMdPath, '## 工作区规范');

    loadWorkspaceSystemMd(tmpDir);

    // info 第二次调用应返回相同内容（缓存命中）
    const content = loadWorkspaceSystemMd(tmpDir);
    expect(content).toBe('## 工作区规范');
  });

  // info 测试用例 2: loadWorkspaceMemoryFiles 重复调用命中缓存
  it('loadWorkspaceMemoryFiles 重复调用第二次不触发 readFile', async () => {
    fs.writeFileSync(path.join(tmpDir, 'SOUL.md'), '人格内容');

    await loadWorkspaceMemoryFiles(tmpDir);

    // info 第二次调用应命中缓存,readFile 不被调用
    const readSpy = jest.spyOn(fs.promises, 'readFile');
    const files = await loadWorkspaceMemoryFiles(tmpDir);
    expect(files!.soul).toBe('人格内容');
    expect(readSpy).not.toHaveBeenCalled();
    readSpy.mockRestore();
  });

  // info 测试用例 3: shouldRunBootstrap 读取 SOUL.md 命中缓存
  it('shouldRunBootstrap 重复调用第二次 SOUL.md 命中缓存', async () => {
    const longContent = '# 人格\n\n' + 'C'.repeat(SOUL_CONTENT_THRESHOLD + 10);
    fs.writeFileSync(path.join(tmpDir, 'SOUL.md'), longContent);

    await shouldRunBootstrap(tmpDir, undefined, false);

    // info 第二次调用应命中缓存
    const readSpy = jest.spyOn(fs.promises, 'readFile');
    const result = await shouldRunBootstrap(tmpDir, undefined, false);
    expect(result).toBe(false);
    expect(readSpy).not.toHaveBeenCalled();
    readSpy.mockRestore();
  });
});
