/**
 * 仓库扫描器类型定义
 * 主进程侧类型，包含内部扫描用类型
 */

/** 扫描到的原始文件信息（主进程内部使用，不返回前端） */
export interface ScannedAgentFile {
  /* 文件绝对路径 */
  filePath: string;
  /* 相对路径（相对于选中的根目录） */
  relativePath: string;
  /* 文件名（不含扩展名） */
  fileName: string;
  /* 文件大小（字节） */
  fileSize: number;
  /* 所在子目录名（作为分类推断依据） */
  parentDir: string | null;
}

/** 解析后的Agent定义（前后端共用，与渲染进程types/repoImport.ts中ParsedAgentDefinition对齐） */
export interface ParsedAgentDefinition {
  /* 来源文件相对路径 */
  sourcePath: string;
  /* 来源文件名 */
  sourceFileName: string;
  /* Agent名称 */
  name: string;
  /* Agent描述 */
  description: string;
  /* 角色职责（对应Role） */
  role: string;
  /* 角色目标（对应Goal） */
  goal: string;
  /* 背景故事（对应Backstory） */
  backstory: string;
  /* 能力标签（原始字符串数组，映射时转换为RoleCapability[]） */
  capabilities: string[];
  /* 触发关键词（仅前端展示/分组用，不持久化） */
  triggerKeywords: string[];
  /* 完整提示词内容 */
  promptContent: string;
  /* 分类（来自目录结构或frontmatter，仅前端展示/分组用，不持久化） */
  category: string | null;
  /* 图标emoji */
  icon: string | null;
  /* frontmatter原始数据 */
  frontmatter: Record<string, unknown> | null;
}

/** 适配器接口 */
export interface RepoAdapter {
  /* 适配器名称 */
  name: string;
  /* 适配器优先级（数值越小优先级越高） */
  priority: number;
  /* 检测目录结构是否匹配此适配器 */
  detect: (files: ScannedAgentFile[]) => boolean;
  /* 从文件列表中筛选Agent文件 */
  filterAgentFiles: (files: ScannedAgentFile[]) => ScannedAgentFile[];
  /* 解析单个文件内容为AgentDefinition */
  parse: (file: ScannedAgentFile, content: string) => ParsedAgentDefinition | null;
}

/** 路径安全校验结果 */
export interface PathValidationResult {
  /* 是否安全 */
  safe: boolean;
  /* 不安全原因 */
  reason?: string;
}
