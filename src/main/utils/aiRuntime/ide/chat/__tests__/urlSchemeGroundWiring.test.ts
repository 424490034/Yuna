/**
 * @jest-environment node
 */
// info URL 协议层地基接线测试（P1 恒注入 / P3a 审批 fail-closed / P3e historyAccessor / P8 rule sync 全字段）：
// info ideChatService 顶层依赖无法在 jest 直接加载，接线断言走源码契约（既有范式，同 turnPrepUsagePinWiring.test.ts）
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// info ideChatService 源码（接线契约断言数据源）
const chatServiceSource = readFileSync(join(__dirname, '..', 'ideChatService.ts'), 'utf8');

/** 取源码中 anchor 首次出现的下标（缺失时断言失败便于定位） */
function indexOfOrThrow(anchor: string): number {
  const index = chatServiceSource.indexOf(anchor);
  expect(index).toBeGreaterThanOrEqual(0);
  return index;
}

describe('P1：scheme 文档段恒注入（xdev 关闭仍广告已注册 scheme）', () => {
  it('xdev 关闭分支调用 buildAlwaysOnSchemeDocsSection 并注入 process 技能/规则门禁源', () => {
    expect(chatServiceSource).toContain('buildAlwaysOnSchemeDocsSection(');
    const idx = indexOfOrThrow('const schemeDocsSection = buildAlwaysOnSchemeDocsSection(');
    const block = chatServiceSource.slice(idx, idx + 900);
    expect(block).toContain('getProcessSkills()');
    expect(block).toContain('getProcessRules()');
    // info 紧邻的上一行保证协议路由已注册（幂等；描述段只依赖注册表与会话事实）
    const preBlock = chatServiceSource.slice(idx - 200, idx + 700);
    expect(preBlock).toContain('ensureRouterRegistered()');
  });

  it('恒注入路径不依赖 xd 装配运行时（仅依赖路由器与 SchemeHost）', () => {
    const idx = indexOfOrThrow('const schemeDocsSection = buildAlwaysOnSchemeDocsSection(');
    const block = chatServiceSource.slice(idx, idx + 900);
    // info 恒注入分支内不得引用 threadXdevRuntime（该运行时仅 xdev 开启时存在）
    expect(block).not.toContain('threadXdevRuntime');
  });
});

describe('P3a：URL 写审批回调 fail-closed', () => {
  it('requestUrlApproval 经 createUrlWriteApprovalFn（内走 resolveUrlWriteGateAction 带 url），无 allow 命中不落 pass', () => {
    // info 审批工厂：原生工具 URL 写门与命令通道共用同一 fail-closed 实现
    const factoryIdx = indexOfOrThrow('function createUrlWriteApprovalFn(');
    const factoryBlock = chatServiceSource.slice(factoryIdx, factoryIdx + 1400);
    expect(factoryBlock).toContain('resolveUrlWriteGateAction(');
    expect(factoryBlock).toContain('policyKey, url }');
    // info 不再走 resolveToolGateDecision 的通用兜底 pass（无命中须 ask）
    expect(factoryBlock).not.toContain('resolveToolGateDecision(interaction, policyKey');
    // info 原生工具装配点消费工厂（而非内联实现）
    expect(chatServiceSource).toContain('requestUrlApproval: createUrlWriteApprovalFn(interaction)');
    // info 命令通道 URL 文件系统装配点同样消费工厂（超档写挂同一审批链）
    expect(chatServiceSource).toContain('requestApproval: createUrlWriteApprovalFn(interaction)');
  });
});

describe('P3e：buildIdeXdevRuntime 传 historyAccessor（消除死分支）', () => {
  it('buildHistorySnapshotAccessor 构建并透传给 buildIdeXdevRuntime', () => {
    expect(chatServiceSource).toContain('async function buildHistorySnapshotAccessor(');
    const idx = indexOfOrThrow('const historyAccessor = await buildHistorySnapshotAccessor();');
    const block = chatServiceSource.slice(idx, idx + 500);
    expect(block).toContain('historyAccessor');
    expect(block).toContain('buildIdeXdevRuntime(');
  });
});

describe('P8：syncProcessRules 传全 filePath/description 字段', () => {
  it('磁盘规则元数据携带 filePath 与 description（rule:// locate/complete 恢复）', () => {
    const idx = indexOfOrThrow('const urlRuleMetas: UrlRuleMeta[] = [');
    const block = chatServiceSource.slice(idx, idx + 900);
    expect(block).toContain('filePath: path.resolve(workspaceRoot, rule.relPath)');
    expect(block).toContain('description: rule.description');
    expect(block).toContain('syncProcessRules(urlRuleMetas)');
    // info syncProcessRules 已透传 description：不再需要 setProcessRules 二次补写
    expect(block).not.toContain('setProcessRules(urlRuleMetas)');
  });
});

describe('命令通道 URL 文件系统接线（run_command）', () => {
  it('审批门后装配 IdeUrlShellFsSession 并 prepareCommand；失败按 errno 风格作工具结果', () => {
    const idx = indexOfOrThrow('const urlShellSession = new IdeUrlShellFsSession({');
    const block = chatServiceSource.slice(idx, idx + 3000);
    expect(block).toContain('prepareCommand(effectiveCommand)');
    expect(block).toContain('error: ${err.code} ${err.message}');
    // info 超档写审批缝与原生工具 URL 写门共用同一 fail-closed 工厂
    expect(block).toContain('requestApproval: createUrlWriteApprovalFn(interaction)');
    // info out:// 回复经 finalize 投递（注入缝入转录；线程无注入缝时兜底回显）
    expect(block).toContain('const finalized = await urlShellSession.finalize(urlShellPrepared');
  });

  it('命令通道会话形状携带 xdevState（bash/run_command 读 xd:// 不再报未挂载）', () => {
    // info 设备状态在执行期按线程读取当前装配运行时快照，供命令通道的 xd:// 解析使用
    const idx = indexOfOrThrow('const urlShellXdevRuntime = threadId ? getThreadXdevRuntime(threadId) : undefined;');
    const block = chatServiceSource.slice(idx, idx + 1400);
    expect(block).toContain('session: {');
    expect(block).toContain('xdevState: toSessionXdevState(urlShellXdevRuntime, threadId)');
    expect(block).toContain('threadId,');
  });

  it('下游消费 preparedCommand（pty 写行 / shell spawn）且执行完成 finalize', () => {
    expect(chatServiceSource).toContain('const preparedCommand = urlShellPrepared.command;');
    // info pty 写行消费改写产物（物化目录不可存活期清理时回退原文本）
    expect(chatServiceSource).toContain('svc.writeTerminalLine(session.id, ptyCommand)');
    // info shell spawn（前台与后台闭包共用执行体）消费改写产物
    expect(chatServiceSource).toContain("['-lc', preparedCommand]");
    expect(chatServiceSource).toContain("['-c', preparedCommand]");
    expect(chatServiceSource).toContain("['/d', '/s', '/c', preparedCommand]");
    // info 后台任务闭包收尾 finalize（中止不投递回复）
    expect(chatServiceSource).toContain('await finalizeUrlShell(jobSignal.aborted)');
    // info 前台收尾 finalize（用户中止路径丢弃回复）
    expect(chatServiceSource).toContain("return 'error: 已由用户中止。' + (await finalizeUrlShell(true));");
  });

  it('run_command 描述声明 scheme:// 路径用法（重定向/普通词/cd/glob）', () => {
    const idx = indexOfOrThrow("set['run_command'] = aiTool({");
    const block = chatServiceSource.slice(idx, idx + 4000);
    expect(block).toContain('skill://');
    expect(block).toContain('redirection targets, plain words, cd and glob operands');
  });
});

describe('后台任务管道流接线（proc://<id>/streams）', () => {
  it('spawn 站点创建记录器、data 回调 append、注册时挂任务行', () => {
    expect(chatServiceSource).toContain('new IdeJobStreamRecorder()');
    expect(chatServiceSource).toContain('jobStreams.append(jobStdoutStreamId, chunk)');
    expect(chatServiceSource).toContain('jobStreams.append(jobStderrStreamId, chunk)');
    expect(chatServiceSource).toContain('streams: jobStreams,');
  });
});

describe('技能重发现 hook 注入（B1 架构适配）', () => {
  it('装配侧 syncProcessSkills 后注入重发现 hook（重跑收集 + 刷新进程快照）', () => {
    const idx = indexOfOrThrow('setSkillRediscoveryHook(async () => syncProcessSkills(');
    const block = chatServiceSource.slice(idx - 400, idx + 200);
    // info 装配点并入项目已安装技能补位后再编译 URL 元数据（与轮次装配同域）
    expect(block).toContain('syncProcessSkills(await recollectAssemblySkills(workspaceRoot))');
    expect(block).toContain('recollectAssemblySkills(workspaceRoot)');
  });
});

describe('会话交互事实注入读工具存在判定（skill:// 门禁）', () => {
  it('恒注入与 xdev 两条路径的 sessionFacts 均携带 hasSkillReader', () => {
    const alwaysIdx = indexOfOrThrow('const schemeDocsSection = buildAlwaysOnSchemeDocsSection(');
    const alwaysBlock = chatServiceSource.slice(alwaysIdx, alwaysIdx + 700);
    expect(alwaysBlock).toContain('hasSkillReader');
    const factsIdx = indexOfOrThrow('const sessionFacts = {');
    const factsBlock = chatServiceSource.slice(factsIdx, factsIdx + 400);
    expect(factsBlock).toContain("hasSkillReader: 'read_file' in set || 'read' in set");
  });
});

describe('只读聚焦会话源工件目录装配（seance 受限作用域）', () => {
  it('urlSession 按注册表只读聚焦会话判定注入 seanceSourceArtifactsDir', () => {
    // info 判定函数：仅注册表中 readOnly + 聚焦别名的子代理任务才给源目录
    expect(chatServiceSource).toContain('function resolveSeanceSourceArtifactsDir(');
    const guardIdx = indexOfOrThrow('function resolveSeanceSourceArtifactsDir(');
    const guardBlock = chatServiceSource.slice(guardIdx, guardIdx + 700);
    expect(guardBlock).toContain('isSeanceType(task.subagentType)');
    expect(guardBlock).toContain('task.readOnly !== true');
    expect(guardBlock).toContain('resolveThreadArtifactsDir(threadId)');
    // info 装配点：urlSession 注入该字段并穿线到路由上下文
    const idx = indexOfOrThrow('const seanceSourceDir = resolveSeanceSourceArtifactsDir(');
    const block = chatServiceSource.slice(idx, idx + 1400);
    expect(block).toContain('seanceSourceArtifactsDir: seanceSourceDir');
  });
});
