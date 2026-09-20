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
