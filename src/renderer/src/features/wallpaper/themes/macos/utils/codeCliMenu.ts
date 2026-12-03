import { CODE_CLI_TOOL_PRESET_MAP } from '../../../../../../../shared/data/presets/codeCliTools';
import type { CodeCli, CodeCliToolState } from '../../../../../../../shared/types/codeCli';
import type { ProjectModel } from '../../../../../../../main/utils/nodeServer/types/project/basicsTypes';
import type { MacMenuItem } from '../providers';
import { MacContextActionKeys } from '../consts/contextMenu/contextMenuKeys';

// info 编码 CLI 顶级菜单项稳定 key
export const CODE_CLI_MENU_KEY = 'code-cli';

// info 编码 CLI 加载占位项 key
export const CODE_CLI_LOADING_KEY = 'code-cli-loading';

// info 编码 CLI 二级/三级子菜单的最大滚动高度
const CODE_CLI_SUB_MENU_MAX_HEIGHT = 450;

// info 构建菜单只需要项目标识与名称
type CodeCliMenuProject = Pick<ProjectModel, 'id' | 'projectName'>;

// info 构建菜单只需要安装状态，完整配置可直接传入
type CodeCliMenuConfig = Partial<
  Record<string, Pick<CodeCliToolState, 'installStatus'>>
>;

// info 创建编码 CLI 加载占位子项，保证右键菜单打开后立即有可展开反馈
export const createCodeCliLoadingItem = (): MacMenuItem => ({
  key: CODE_CLI_LOADING_KEY,
  label: '加载中…',
  disabled: true,
});

// info 解析编码 CLI 子菜单内容：数据未就绪时使用占位项，避免菜单项无可展开内容
export const resolveCodeCliMenuChildren = (
  items: MacMenuItem[] | null,
): MacMenuItem[] => items ?? [createCodeCliLoadingItem()];

// info 判断是否为编码 CLI 顶级菜单项
const isCodeCliMenuItem = (item: MacMenuItem): boolean =>
  item.key === CODE_CLI_MENU_KEY || item.label === '编码 CLI';

// info 判断当前菜单是否包含编码 CLI 项
export const hasCodeCliMenuItem = (items: MacMenuItem[]): boolean =>
  items.some(isCodeCliMenuItem);

// info 把编码 CLI 子菜单挂到桌面菜单项上，兼容没有 key 的旧数据
export const withCodeCliMenuChildren = (
  items: MacMenuItem[],
  children: MacMenuItem[],
): MacMenuItem[] =>
  items.map((item) =>
    isCodeCliMenuItem(item)
      ? { ...item, key: CODE_CLI_MENU_KEY, children }
      : item,
  );

// info 从编码 CLI 配置快照与项目列表构建已安装工具子菜单
export const buildCodeCliMenuItems = (
  configs: CodeCliMenuConfig,
  projects: readonly CodeCliMenuProject[],
): MacMenuItem[] => {
  return Object.entries(configs)
    .filter(
      ([, state]) =>
        state &&
        (state.installStatus === 'installed' ||
          state.installStatus === 'installed-system'),
    )
    .map(([toolId]) => {
      const preset = CODE_CLI_TOOL_PRESET_MAP[toolId as CodeCli];
      return {
        key: `${CODE_CLI_MENU_KEY}-tool-${toolId}`,
        label: preset?.name ?? toolId,
        maxHeight: CODE_CLI_SUB_MENU_MAX_HEIGHT,
        children: [
          {
            key: `${CODE_CLI_MENU_KEY}-open-${toolId}`,
            label: '直接打开',
            action: MacContextActionKeys.OpenCodeCli,
            params: { toolId },
          },
          ...projects.map((project) => ({
            key: `${CODE_CLI_MENU_KEY}-project-${toolId}-${project.id}`,
            label: project.projectName,
            action: MacContextActionKeys.OpenCodeCli,
            params: { toolId, projectId: project.id },
          })),
        ],
      };
    });
};
