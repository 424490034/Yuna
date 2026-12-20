/**
 * DSH 插件兼容能力静态识别。
 *
 * 只按官方公开服务键、Hook 名和标准槽位名识别明确命中的已知限制。
 * 这些能力在 IDE 中可能仍可运行，但语义并非官方 100% 等价，因此用于把
 * plugins:doctor / 安装预检的结论降为“部分支持”，不拿来冒充阻断。
 */
import fs from 'node:fs';
import path from 'node:path';

/** 一条已知兼容限制。 */
export interface DshPluginCompatibilityLimitation {
  readonly id: string;
  readonly title: string;
  readonly detail: string;
}

interface LimitationRule extends DshPluginCompatibilityLimitation {
  readonly matches: (source: string) => boolean;
}

const LIMITATION_RULES: readonly LimitationRule[] = [
  {
    id: 'use-conversation',
    title: 'useConversation 部分投影',
    detail: 'IDE 不运行官方 ui-conversation 会话装配器；依赖完整 ConversationSnapshot 自定义视图的插件可能显示不完整',
    matches: source => /\buseConversation\b|\bConversationSnapshot\b/.test(source),
  },
  {
    id: 'account-ui',
    title: 'accountUi 占位',
    detail: 'IDE 没有 DeepSeek 平台账号与通知中心对应物，accountUi 仅提供稳定占位与客户端元数据',
    matches: source => /\baccountUi\b/.test(source),
  },
  {
    id: 'workspace-summary',
    title: 'workspaceChanges.summary 延迟可用',
    detail: '首次同步读取可能返回 undefined，宿主摘要异步拉取后才可从缓存读取',
    matches: source =>
      /\bworkspaceChanges\b[^\r\n]{0,160}\bsummary\s*\(/.test(source)
      || /\bsummary\s*\([^\r\n]{0,160}\bworkspaceChanges\b/.test(source),
  },
  {
    id: 'web-terminals',
    title: 'webTerminals 简化桥接',
    detail: '终端基础操作已映射到 IDE 终端，但 agent 交还控制和 roster 流语义为简化实现',
    matches: source => /\bwebTerminals\b/.test(source),
  },
  {
    id: 'slot-mnemon',
    title: 'Mnemon 专用槽位无宿主出口',
    detail: 'mnemon.component.settings/status 与 mnemon.source.page 没有对应 IDE 容器，除非插件自行渲染子槽',
    matches: source => /mnemon\.(?:component\.(?:settings|status)|source\.page)/.test(source),
  },
  {
    id: 'slot-settings-plugin-icon',
    title: 'settings.plugins.sectionIcon 无消费方',
    detail: 'IDE 插件设置页支持页面内容，但不会渲染官方插件节图标槽',
    matches: source => /settings\.plugins\.sectionIcon/.test(source),
  },
  {
    id: 'slot-conversation-images',
    title: 'conversation.images.content 无消费方',
    detail: '官方图片内容 Factory 没有映射到 IDE 消息图片渲染器',
    matches: source => /conversation\.images\.content/.test(source),
  },
  {
    id: 'slot-approximate',
    title: '会话/侧栏槽位近似映射',
    detail: '会话头部、输入区、消息尾部、模型选项、侧栏文档与设置入口中的部分官方槽位映射到近似 IDE 出口，owner props 或位置可能与官方不同',
    matches: source =>
      /\bconversation\.(?:header(?:\.leading)?|composer\.(?:bar|dock)|input\.(?:left|right|dock|model(?:\.(?:options|pane|teamIcon))?)|chat\.(?:assistant-actions|reasoning\.body|turnTail)|hero\.workspace\.(?:directoryFlow|mark)|session(?:\.header\.(?:corner|utilities)|\.panel\.section\.actions)?|user\.text\.node)\b/.test(source)
      || /\b(?:sidebar\.right\.pane\.tab(?:\.title)?|sidebar\.right\.tab\.(?:document(?:\.(?:action|actions|office\.(?:native|pdf|spreadsheet|unpreviewable)(?:\.action)?))?|files\.actions|guide(?:\.actions|\.entry)?|menu\.item))\b/.test(source)
      || /\b(?:sidebar\.(?:brand\.(?:mark|name)|panellist\.(?:actions|trailing)|session\.row\.(?:hover|leading|trailing)|toggle\.badge|workspaces\.(?:directoryFlow|session\.menu\.item|session\.row\.action))|settings\.models\.(?:footer|provider-card|sign-in)|settings\.remoteConnection\.(?:content|extensions)|shell\.(?:bottom|leading)|rightbar(?:\.session)?|main\.conversation)\b/.test(source)
      || /\bdeliverables\.review\.file\.actions\b/.test(source),
  },
  {
    id: 'slot-missing-top-level',
    title: '官方 UI 槽位无宿主出口',
    detail: '连接器、Forge 评审、开发工具底栏、Markdown 代码围栏扩展和新建会话 HOC 槽位尚未映射到 IDE 容器',
    matches: source =>
      /\b(?:connectors\.(?:actions|custom)|devtools\.bottom\.tab|forge\.(?:change-request\.card\.actions|changes\.file\.menu|changes\.toolbar|diff\.comment\.actions|diff\.line\.annotation|review\.conversation)|conversation\.chat\.markdown\.fence|sidebar\.session\.action)\b/.test(source),
  },
];

/** 从客户端/服务端代码文本中识别已知兼容限制。 */
export function findDshPluginCompatibilityLimitations(
  source: string,
): DshPluginCompatibilityLimitation[] {
  const found: DshPluginCompatibilityLimitation[] = [];
  for (const rule of LIMITATION_RULES) {
    if (rule.matches(source)) {
      found.push({ id: rule.id, title: rule.title, detail: rule.detail });
    }
  }
  return found;
}

const MAX_SCAN_FILES = 96;
const MAX_SINGLE_FILE_BYTES = 8 * 1024 * 1024;
const MAX_TOTAL_BYTES = 24 * 1024 * 1024;
const SKIPPED_DIRECTORIES = new Set(['node_modules', '.git', '.hg', '.svn', 'assets', 'locales']);
const SCANNED_EXTENSIONS = new Set(['.js', '.mjs', '.cjs']);
const MANIFEST_FILES = [
  'package.json',
  'async.plugin.json',
  'plugin.json',
  '.claude-plugin/plugin.json',
];

/** 读取插件运行时代码与清单，按文件数和字节数设上限，避免诊断拖慢插件页。 */
function readCompatibilitySource(installDir: string): string {
  const root = path.resolve(installDir);
  const files: string[] = [];
  for (const relative of MANIFEST_FILES) {
    const candidate = path.join(root, relative);
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) files.push(candidate);
  }

  const pending = [root];
  while (pending.length > 0 && files.length < MAX_SCAN_FILES) {
    const current = pending.pop();
    if (!current) break;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (files.length >= MAX_SCAN_FILES) break;
      if (entry.isSymbolicLink()) continue;
      const absolute = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRECTORIES.has(entry.name)) pending.push(absolute);
        continue;
      }
      if (entry.isFile() && SCANNED_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
        files.push(absolute);
      }
    }
  }

  let totalBytes = 0;
  const chunks: string[] = [];
  for (const file of files) {
    try {
      const stat = fs.statSync(file);
      if (stat.size === 0 || stat.size > MAX_SINGLE_FILE_BYTES || totalBytes + stat.size > MAX_TOTAL_BYTES) {
        continue;
      }
      totalBytes += stat.size;
      chunks.push(fs.readFileSync(file, 'utf8'));
    } catch {
      // info 单个损坏/不可读文件不阻断其余文件的能力识别。
    }
  }
  return chunks.join('\n');
}

/** 扫描插件安装目录中的已知部分支持能力；任何 IO 失败都降级为空限制。 */
export function scanDshPluginCompatibilityLimitations(
  installDir: string,
): DshPluginCompatibilityLimitation[] {
  try {
    return findDshPluginCompatibilityLimitations(readCompatibilitySource(installDir));
  } catch {
    return [];
  }
}