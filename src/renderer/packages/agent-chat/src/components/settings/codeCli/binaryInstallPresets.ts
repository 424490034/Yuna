// info 下载源预设列表（URL 字段可选预设，也可自由输入；留空 = 不覆盖走自动选择）
export interface BinaryInstallPreset {
  // info 预设显示名
  label: string;
  // info 预设 URL（空串表示"默认"，不覆盖）
  url: string;
}

// info 首项恒为"默认"（空串）：选中后回到自动选择，避免选过预设后无法还原
const DEFAULT_PRESET: BinaryInstallPreset = { label: '默认', url: '' };

// info GitHub releases 下载镜像前缀（对应 MISE_URL_REPLACEMENTS；GitHub API 仍直连）
export const GITHUB_MIRROR_PRESETS: readonly BinaryInstallPreset[] = [
  DEFAULT_PRESET,
  { label: 'ghfast.top', url: 'https://ghfast.top' },
  { label: 'ghproxy.net', url: 'https://ghproxy.net' },
];

// info npm registry 镜像（对应 NPM_CONFIG_REGISTRY）
export const NPM_REGISTRY_PRESETS: readonly BinaryInstallPreset[] = [
  DEFAULT_PRESET,
  { label: 'npmmirror（国内）', url: 'https://registry.npmmirror.com' },
  { label: 'npm 官方', url: 'https://registry.npmjs.org' },
];

// info pip index 镜像（对应 PIP_INDEX_URL；pipx 场景派生 MISE_PIPX_REGISTRY_URL）
export const PIP_INDEX_PRESETS: readonly BinaryInstallPreset[] = [
  DEFAULT_PRESET,
  { label: '清华 TUNA（国内）', url: 'https://pypi.tuna.tsinghua.edu.cn/simple' },
  { label: '阿里云（国内）', url: 'https://mirrors.aliyun.com/pypi/simple/' },
  { label: 'PyPI 官方', url: 'https://pypi.org/simple' },
];

// info URL 格式校验：仅允许 http/https，保存前拒绝非法地址（不落盘）
export function isValidInstallUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}
