/**
 * @jest-environment node
 */
// info 轮次接线测试（WS-AH 模型提及 / WS-AL workspaceRoot / WS-AD 用量锚定 / WS-V 钉账户）：
// info ideChatService 顶层依赖无法在 jest 直接加载，接线断言走源码契约（既有范式，同 costGateWiring.test.ts）；
// info 纯核心语义由 modelMentionCore/credentialPinCore/contextBandCore 既有单测覆盖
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

/** 截取 prep 调用入参对象全文（首个 `});` 收口） */
function prepCallBlock(): string {
  const start = indexOfOrThrow('const prep = prepareAgentUserTurn({');
  const end = chatServiceSource.indexOf('});', start);
  return chatServiceSource.slice(start, end);
}

describe('WS-AH 模型提及接线', () => {
  it('可提及清单来自设置快照 models.entries（读取助手就位）', () => {
    expect(chatServiceSource).toContain('function readIdeMentionableModels()');
    const fnStart = indexOfOrThrow('function readIdeMentionableModels()');
    const block = chatServiceSource.slice(fnStart, fnStart + 700);
    expect(block).toContain('models?.entries');
    expect(block).toContain('IdeModelSettingsSnapshot');
  });

  it('可提及条目携带速度能力（族 → supportedSpeeds，来源未知保持全允许）', () => {
    const fnStart = indexOfOrThrow('function readIdeMentionableModels()');
    const block = chatServiceSource.slice(fnStart, fnStart + 1200);
    expect(block).toContain('resolveProviderApiProtocol(');
    expect(block).toContain('supportedModelSpeeds({ family })');
    expect(block).toContain('supportedSpeeds');
  });

  it('既有授权自会话分支条目回放（readModelMentions + 进程缓存条目）', () => {
    expect(chatServiceSource).toContain("from '../session/sessionEntriesCore'");
    expect(chatServiceSource).toContain('readModelMentions(getCachedSessionEntries(threadId) ?? [])');
  });

  it('prep 收到 modelMentions（清单 + 既有授权）', () => {
    const block = prepCallBlock();
    expect(block).toContain('modelMentions:');
    expect(block).toContain('models: readIdeMentionableModels()');
    expect(block).toContain('existingMentions:');
  });

  it('prep 新增授权经 onModelMentionsAdded 回调交调用方落库（空数组不发射）', () => {
    expect(chatServiceSource).toContain(
      'if (options.onModelMentionsAdded && prep.addedModelMentions.length > 0)',
    );
    expect(chatServiceSource).toContain('options.onModelMentionsAdded(prep.addedModelMentions)');
    // info 回调契约声明于 IdeChatTurnOptions（调用方落库接线依据）
    expect(chatServiceSource).toContain('onModelMentionsAdded?: (mentions: ModelMention[]) => void;');
  });

  it('@model 委派说明块注入易变段（无新增授权时 null 不注入）', () => {
    const volatileIdx = indexOfOrThrow('const volatileInput: string[] = [];');
    const block = chatServiceSource.slice(volatileIdx, volatileIdx + 1800);
    expect(block).toContain('if (prep.modelMentionBlock)');
  });
});

describe('WS-AL workspaceRoot 传参', () => {
  it('prep 入参携带 workspaceRoot（规则 @ 引用内联展开生产可达）', () => {
    expect(prepCallBlock()).toContain('workspaceRoot,');
  });

  it('旧路径 expandRuleImports 保持原样（仅登记语义差异，不改动）', () => {
    expect(chatServiceSource).toContain('expandRuleImports(');
  });
});

describe('WS-AD 用量锚定接线', () => {
  it('轮末收口：以最近 usage 回执为锚计量（delta=0，无锚回退本地估算）', () => {
    expect(chatServiceSource).toContain("from './contextUsageRuntimeCore'");
    const anchorIdx = indexOfOrThrow('options.onUsageAnchor?.({');
    const block = chatServiceSource.slice(anchorIdx, anchorIdx + 1600);
    expect(block).toContain('meterContextUsage({');
    expect(block).toContain('usage: lastStepUsage');
    expect(block).toContain('deltaTokens: 0');
    expect(block).toContain('fallbackEstimateTokens: estimateHistoryTokensAnchored(history)');
  });

  it('band 非 none 时发射越界观测（与压缩触发链同刻度）', () => {
    const anchorIdx = indexOfOrThrow('options.onUsageAnchor?.({');
    const block = chatServiceSource.slice(anchorIdx, anchorIdx + 2200);
    expect(block).toContain('reportUsageBoundary({');
    expect(block).toContain('resolveCompactBand(turnMetering.usedTokens, turnThresholdTokens)');
    expect(block).toContain('source: turnMetering.source');
  });

  it('轮内 band 判定带锚：最近请求回执优先，无锚回退估算（bit-identical）', () => {
    expect(chatServiceSource).toContain(
      'resolveCompactBand(stepUsedTokens, stepTokenLimit, lastStepUsageReceipt?.inputTokens)',
    );
    // info 回执仅输入侧总量为正才构成有效锚
    expect(chatServiceSource).toContain('if (stepUsage.inputTokens > 0)');
    expect(chatServiceSource).toContain(
      'lastStepUsageReceipt = { inputTokens: stepUsage.inputTokens };',
    );
  });
});

describe('WS-V 钉账户接线', () => {
  it('核心接入：持久化钉存储与生命周期 API 就位（钉住跨重启恢复）', () => {
    expect(chatServiceSource).toContain("from '../../core/credentialPinCore'");
    expect(chatServiceSource).toContain("from '../../core/credentialPinPersistence'");
    expect(chatServiceSource).toContain('createPersistedCredentialPinStore()');
    expect(chatServiceSource).toContain('pinServedAccount(ideCredentialPinStore');
    expect(chatServiceSource).toContain('getPinnedAccount(ideCredentialPinStore');
    expect(chatServiceSource).toContain('unpinServedAccount(ideCredentialPinStore');
  });

  it('轮次上下文发起钉住解析：开关门禁 + 失配优雅解钉回退', () => {
    const fnStart = indexOfOrThrow('function resolveIdeThreadCredentialPin(');
    const block = chatServiceSource.slice(fnStart, fnStart + 1000);
    expect(block).toContain('resolveCredentialPinEnabled()');
    expect(block).toContain('if (!pinned)');
    expect(block).toContain('pinned !== servedAccountId');
    expect(block).toContain('unpinServedAccount(ideCredentialPinStore, threadId)');
  });

  it('轮前解析位于模型解析成功之后（钉住解析不改变既有解析链）', () => {
    const resFailIdx = indexOfOrThrow('const errorText = buildFailedTurnErrorText(resolution.error);');
    const callIdx = indexOfOrThrow('resolveIdeThreadCredentialPin(threadId, resolution.config.accountId)');
    expect(callIdx).toBeGreaterThan(resFailIdx);
  });

  it('钉住写入位于轮次成功用量收口点', () => {
    const usageIdx = indexOfOrThrow('options.onUsage?.({');
    const block = chatServiceSource.slice(usageIdx, usageIdx + 800);
    expect(block).toContain('pinServedAccount(ideCredentialPinStore, threadId, resolution.config.accountId)');
  });

  it('轮次发起钉亲和注册：解析生效注册轮次钉 Key，轮末统一清除', () => {
    // info 读取点接收解析结论（钉住生效判定依据）
    expect(chatServiceSource).toContain(
      'const pinnedAccountId = resolveIdeThreadCredentialPin(threadId, resolution.config.accountId);',
    );
    // info 注册点：钉住生效时以 vendorId + apiKey 注册（与鉴权池 providerId / Key 维度一致）
    const regIdx = indexOfOrThrow(
      'registerTurnPinnedAccountKey(resolution.config.vendorId, resolution.config.apiKey);',
    );
    // info 注册须位于重复发送兜底之后：轮前门（冷却/成本闸/重复发送）失败不残留注册
    const dupIdx = indexOfOrThrow('当前会话已有进行中的对话');
    expect(regIdx).toBeGreaterThan(dupIdx);
    // info 轮末收口：finally 统一清除本 provider 注册（注册表无轮次边界，防跨轮/跨线程残留），
    // info 清除位置须在注册位置之后（同一 finally 块内注释锚定）
    const clearIdx = indexOfOrThrow('clearTurnPinnedAccountKey(resolution.config.vendorId);');
    expect(chatServiceSource.slice(clearIdx - 200, clearIdx)).toContain('轮次钉注册表无轮次边界');
    expect(clearIdx).toBeGreaterThan(regIdx);
  });
});
