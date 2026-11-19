/**
 * proToolDefinitions — 专业工具静态定义
 *
 * 只描述工具标识、展示信息、环境变量键与安装提示；
 * 不包含探测、启用状态或任何安装行为。
 */

/** 专业工具标识 */
export type ProToolId = 'ida' | 'markit' | 'stencil' | 'sharpshooter';

/** 专业工具静态定义 */
export interface ProToolDefinition {
  /** 工具标识 */
  id: ProToolId;
  /** 展示名称 */
  displayName: string;
  /** 功能说明 */
  description: string;
  /** 默认命令名 */
  command: string;
  /** 可执行文件路径环境变量 */
  envPathKey: string;
  /** 安装提示 */
  installHint: string;
}

/** 工具顺序 */
export const PRO_TOOL_IDS: readonly ProToolId[] = ['ida', 'markit', 'stencil', 'sharpshooter'];

/** 工具定义表 */
export const PRO_TOOL_DEFINITIONS: Readonly<Record<ProToolId, ProToolDefinition>> = {
  ida: {
    id: 'ida',
    displayName: 'IDA Pro',
    description: '逆向分析数据库与脚本执行',
    command: 'ida',
    envPathKey: 'YUNA_PRO_TOOL_IDA_PATH',
    installHint: '安装 IDA Pro 后在设置中填写可执行文件路径；本应用不会自动下载或安装',
  },
  markit: {
    id: 'markit',
    displayName: 'MarkIt',
    description: '文档转换为 Markdown',
    command: 'markit',
    envPathKey: 'YUNA_PRO_TOOL_MARKIT_PATH',
    installHint: '安装 MarkIt 后在设置中填写可执行文件路径；本应用不会自动下载或安装',
  },
  stencil: {
    id: 'stencil',
    displayName: 'Stencil',
    description: '代码模板与片段生成',
    command: 'stencil',
    envPathKey: 'YUNA_PRO_TOOL_STENCIL_PATH',
    installHint: '安装 Stencil 后在设置中填写可执行文件路径；本应用不会自动下载或安装',
  },
  sharpshooter: {
    id: 'sharpshooter',
    displayName: 'Sharpshooter',
    description: '记忆库整理与归纳',
    command: 'sharpshooter',
    envPathKey: 'YUNA_PRO_TOOL_SHARPSHOOTER_PATH',
    installHint: '安装 Sharpshooter 后在设置中填写可执行文件路径；本应用不会自动下载或安装',
  },
};
