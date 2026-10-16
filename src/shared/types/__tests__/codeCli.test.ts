// info 编码 CLI 共享类型单元测试

import {
  CodeCli,
  CLI_CONFIG_FILE_SPECS,
  getCliConfigTargets,
  PROVIDERLESS_CLI_TOOLS,
} from '../codeCli';
import {
  CODE_CLI_TOOL_PRESETS,
  CODE_CLI_TOOL_PRESET_MAP,
} from '../../data/presets/codeCliTools';

describe('CodeCli 枚举', () => {
  it('包含 PI 工具且值为 pi', () => {
    expect(CodeCli.PI).toBe('pi');
  });

  it('包含 OpenClaw 枚举（快捷卡片，无配置写盘链路）', () => {
    expect(CodeCli.OPENCLAW).toBe('openclaw');
    expect(getCliConfigTargets(CodeCli.OPENCLAW)).toEqual([]);
  });
});

describe('CODE_CLI_TOOL_PRESETS', () => {
  it('共 11 个工具', () => {
    expect(CODE_CLI_TOOL_PRESETS).toHaveLength(11);
  });

  it('preset map 覆盖全部 preset 键', () => {
    for (const preset of CODE_CLI_TOOL_PRESETS) {
      expect(CODE_CLI_TOOL_PRESET_MAP[preset.id]).toBeDefined();
    }
  });

  it('每个 preset 含 executable / packageName / modelProtocol', () => {
    for (const preset of CODE_CLI_TOOL_PRESETS) {
      expect(preset.executable).toBeTruthy();
      expect(preset.packageName).toBeTruthy();
      expect(typeof preset.modelProtocol).not.toBe('undefined');
    }
  });

  it('provider-less 工具无模型协议', () => {
    for (const id of PROVIDERLESS_CLI_TOOLS) {
      // info Set 按放宽的 string 收敛，内置 preset 查表时收敛回 CodeCli 键型
      expect(CODE_CLI_TOOL_PRESET_MAP[id as CodeCli]!.modelProtocol).toBeNull();
    }
  });

  it('launchKind 区分启动方式：DeepSeek Harness 为 web 托管，其余目录型工具为 terminal', () => {
    for (const preset of CODE_CLI_TOOL_PRESETS) {
      const expected =
        preset.id === CodeCli.DEEPSEEK_HARNESS ? 'web' : 'terminal';
      expect(preset.launchKind).toBe(expected);
    }
  });
});

describe('CLI 配置 target', () => {
  it('claude-code 生成 claude-settings target', () => {
    expect(getCliConfigTargets(CodeCli.CLAUDE_CODE)).toEqual(['claude-settings']);
  });

  it('codex 生成 codex-config 与 codex-auth target', () => {
    expect(getCliConfigTargets(CodeCli.OPENAI_CODEX)).toEqual(['codex-config', 'codex-auth']);
  });

  it('qoder-cli 无配置文件', () => {
    expect(getCliConfigTargets(CodeCli.QODER_CLI)).toEqual([]);
  });

  it('claude-settings 配置文件路径为 ~/.claude/settings.json', () => {
    expect(CLI_CONFIG_FILE_SPECS['claude-settings'].path).toBe('~/.claude/settings.json');
  });
});

describe('CODE_CLI_TOOL_PRESETS · ACP 接入', () => {
  // info 二期新增的 4 个 ACP 接入 CLI（qoder-cli 无参考逻辑，不接入）
  const ACP_CLI_IDS = [
    CodeCli.KIMI_CODE,
    CodeCli.GITHUB_COPILOT_CLI,
    CodeCli.PI,
    CodeCli.HERMES,
  ] as const;

  it('4 个新 CLI 均已纳入 acp preset', () => {
    for (const id of ACP_CLI_IDS) {
      expect(CODE_CLI_TOOL_PRESET_MAP[id]!.acp).toBeDefined();
    }
  });

  it('pi 为 adapter 型并由 defineCodeCliTool 推导 acpMiseTool', () => {
    const pi = CODE_CLI_TOOL_PRESET_MAP[CodeCli.PI]!.acp!;
    expect(pi.kind).toBe('adapter');
    expect(pi.acpPackageName).toBe('pi-acp');
    expect(pi.acpBinName).toBe('pi-acp');
    expect(pi.acpMiseTool).toBe(`npm:pi-acp@${pi.acpVersionPin}`);
  });

  it('kimi / copilot / hermes 为 native 型且携带正确 args', () => {
    expect(CODE_CLI_TOOL_PRESET_MAP[CodeCli.KIMI_CODE]!.acp).toMatchObject({
      kind: 'native',
      acpArgs: ['acp'],
    });
    expect(CODE_CLI_TOOL_PRESET_MAP[CodeCli.GITHUB_COPILOT_CLI]!.acp).toMatchObject({
      kind: 'native',
      acpArgs: ['--acp', '--stdio'],
    });
    expect(CODE_CLI_TOOL_PRESET_MAP[CodeCli.HERMES]!.acp).toMatchObject({
      kind: 'native',
      acpArgs: ['acp'],
    });
  });

  it('native 型不推导 acpMiseTool，adapter 型必推导', () => {
    for (const id of ACP_CLI_IDS) {
      const acp = CODE_CLI_TOOL_PRESET_MAP[id]!.acp!;
      if (acp.kind === 'adapter') {
        expect(acp.acpMiseTool).toBeTruthy();
      } else {
        expect(acp.acpMiseTool).toBeUndefined();
      }
    }
  });

  it('qoder-cli 未接入 acp（无参考逻辑，暂不接入）', () => {
    expect(CODE_CLI_TOOL_PRESET_MAP[CodeCli.QODER_CLI]!.acp).toBeUndefined();
  });
});
