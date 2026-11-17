/**
 * @jest-environment node
 */
// 服务等级继承接线：主代理 / 子调用 / 顾问三条请求链都必须读取设置并产出 providerOptions。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** 读取仓库源文件 */
function readSource(...segments: string[]): string {
  return readFileSync(join(__dirname, ...segments), 'utf8');
}

/** 主聊天服务源码 */
const chatServiceSource = readSource('..', 'ideChatService.ts');
/** 子智能体单轮源码 */
const subagentTurnSource = readSource('..', '..', '..', 'agents', 'subagents', 'subagentTurn.ts');
/** 子智能体工具源码 */
const spawnToolSource = readSource('..', '..', '..', '..', '..', 'ai', 'tools', 'builtins', 'SpawnSubagentTool.ts');

describe('服务等级请求链接线', () => {
  it('主代理按协议族写入 providerOptions', () => {
    expect(chatServiceSource).toContain('buildServiceTierProviderOptions({');
    expect(chatServiceSource).toContain('readAgentSettingsSnapshot().serviceTier');
    expect(chatServiceSource).toContain('serviceTierApply.providerOptions');
  });

  it('顾问解析后继承主代理按族选择', () => {
    expect(chatServiceSource).toContain('readServiceTierRuntimeSettings()');
    expect(chatServiceSource).toContain('buildInheritedServiceTierProviderOptions({');
    expect(chatServiceSource).toContain('setting: advisorTierSettings.advisor');
    expect(chatServiceSource).toContain('inherited: advisorTierSettings.main');
    expect(chatServiceSource).toContain('providerOptions: advisorTierApply.providerOptions');
  });

  it('子调用单轮读取继承设置并写入请求', () => {
    expect(subagentTurnSource).toContain('buildInheritedServiceTierProviderOptions({');
    expect(subagentTurnSource).toContain("settings.setting ?? 'inherit'");
    expect(subagentTurnSource).toContain('providerOptions: serviceTierProviderOptions');
  });

  it('IDE 任务子代理（worker / 进程内）继承主代理服务等级', () => {
    expect(chatServiceSource).toContain('setting: subTierSettings.subagent');
    expect(chatServiceSource).toContain('inherited: subTierSettings.main');
    expect(chatServiceSource).toContain('subProviderOptions');
    expect(chatServiceSource).toContain('generation: subGeneration');
  });

  it('子智能体工具从设置快照传入子调用设置', () => {
    expect(spawnToolSource).toContain('readServiceTierRuntimeSettings()');
    expect(spawnToolSource).toContain('setting: serviceTierSettings.subagent');
    expect(spawnToolSource).toContain('inherited: serviceTierSettings.main');
  });
});
