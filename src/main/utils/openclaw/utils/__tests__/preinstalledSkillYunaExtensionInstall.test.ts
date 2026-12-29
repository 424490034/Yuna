// 内置技能安装位置文档与预装清单的一致性校验
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseScannedSkill } from '../../../aiRuntime/prompt/skillScan';
import { WORKSPACE_MCP_CONFIG_PATHS } from '../../../aiRuntime/mcp/workspaceDiscoveryCore';

// 技能标识
const skillSlug = 'yuna-extension-install';

// 仓库根目录（从测试文件向上六层）
const repoRoot = path.resolve(__dirname, '../../../../../..');

// 清单条目形状
interface PreinstalledManifestEntry {
  // 技能标识
  slug: string;
  // 是否为本地随包技能
  local?: boolean;
  // 部署目标
  targets?: string[];
}

// 预装清单形状
interface PreinstalledManifest {
  // 技能条目列表
  skills?: PreinstalledManifestEntry[];
}

// 读取预装技能清单
async function readManifest(): Promise<PreinstalledManifest> {
  const raw = await readFile(
    path.join(repoRoot, 'resources', 'skills', 'preinstalled-manifest.json'),
    'utf8',
  );
  return JSON.parse(raw) as PreinstalledManifest;
}

describe('预装内置技能 yuna-extension-install', () => {
  it('清单登记为本地 yuna 预装技能', async () => {
    const manifest = await readManifest();
    const entry = manifest.skills?.find((item) => item.slug === skillSlug);
    expect(entry).toBeDefined();
    expect(entry?.local).toBe(true);
    expect(entry?.targets).toEqual(['openclaw', 'yuna']);
  });

  it('SKILL.md 可被技能发现层解析且覆盖三类扩展的安装位置', async () => {
    const skillPath = path.join(repoRoot, 'src', 'skills', skillSlug, 'SKILL.md');
    const content = await readFile(skillPath, 'utf8');
    const scanned = parseScannedSkill({
      content,
      skillPath,
      providerId: 'workspace',
      level: 'project',
      requireDescription: true,
    });
    expect(scanned?.name).toBe(skillSlug);
    expect(scanned?.frontmatter.description).toContain('MCP');
    for (const needle of [
      '~/.yuna/skills',
      '.yuna/skills',
      '.mcp.json',
      '.yuna/plugins',
      'yuna-plugins',
      'mcp_install',
      'plugin_manager',
    ]) {
      expect(content).toContain(needle);
    }
    expect(WORKSPACE_MCP_CONFIG_PATHS).toContain('.mcp.json');
  });
});
