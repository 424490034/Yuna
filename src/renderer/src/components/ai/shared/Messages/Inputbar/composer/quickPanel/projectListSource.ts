// info 项目列表面板数据源 — 通过 $ 触发
// info 调用 ProjectList API 获取项目列表，转换为 QuickPanelItem
// info 内存缓存，首次请求期间展示 Loading 占位项
import type { QuickPanelItem } from './suggestionItem';
import { NodeIPCServerUrl, Header } from '../../../../../../../consts/request';
import { axiosInstance } from '../../../../../../../../setupAxios';

// info 缓存
let cachedProjects: QuickPanelItem[] | null = null;
let loadingPromise: Promise<QuickPanelItem[]> | null = null;

// info Loading 占位项
export const WORKSPACE_LOADING_ITEM: QuickPanelItem = {
  id: 'workspace-loading',
  kind: 'workspace',
  label: '加载项目中...',
  disabled: true,
  promptText: '',
};

// info 空列表占位项
const EMPTY_ITEM: QuickPanelItem = {
  id: 'workspace-empty',
  kind: 'workspace',
  label: '暂无项目',
  disabled: true,
  promptText: '',
};

// info 错误占位项
function createErrorItem(message: string): QuickPanelItem {
  return {
    id: 'workspace-error',
    kind: 'workspace',
    label: message,
    disabled: true,
    promptText: '',
  };
}

// info API 响应中的项目类型（仅取需要的字段）
interface ProjectListItem {
  id: number;
  projectName: string;
  projectLocalPath?: string;
}

// info API 响应类型
interface ProjectListResponse {
  list: ProjectListItem[];
  total: number;
}

// info 项目模型 → QuickPanelItem 转换
function projectToItem(project: ProjectListItem): QuickPanelItem | null {
  const localPath = project.projectLocalPath;
  if (!localPath) return null;

  return {
    id: `workspace-${project.id}`,
    kind: 'workspace',
    label: project.projectName,
    description: localPath,
    promptText: project.projectName,
    payload: { projectLocalPath: localPath },
  };
}

// info API 调用
async function fetchProjectList(): Promise<QuickPanelItem[]> {
  const response = await axiosInstance.post<ProjectListResponse>(
    NodeIPCServerUrl.ProjectList,
    { page: 1, pageSize: 200 },
    {
      headers: {
        [Header.Page]: 1,
        [Header.Size]: 200,
      },
    },
  );

  const list = response.data?.list ?? [];
  return (list as ProjectListItem[])
    .map((project: ProjectListItem) => projectToItem(project))
    .filter((item): item is QuickPanelItem => item !== null);
}

// info 获取项目列表（带缓存）
export async function getProjectListItems(
  query: string,
): Promise<QuickPanelItem[]> {
  if (!cachedProjects) {
    if (!loadingPromise) {
      loadingPromise = fetchProjectList()
        .then((items) => {
          cachedProjects = items;
          loadingPromise = null;
          return items;
        })
        .catch((error) => {
          loadingPromise = null;
          const msg =
            error instanceof Error ? error.message : '项目列表加载失败';
          cachedProjects = [createErrorItem(msg)];
          return cachedProjects;
        });
    }
    await loadingPromise;
  }

  const items = cachedProjects ?? [];

  // info 空列表或错误时直接返回占位项
  if (items.length === 0 || (items.length === 1 && items[0].disabled)) {
    return items.length === 0 ? [EMPTY_ITEM] : items;
  }

  // info 按查询过滤
  const lowerQuery = query.toLowerCase().trim();
  if (!lowerQuery) return items;

  const filtered = items.filter(
    (item) =>
      item.label.toLowerCase().includes(lowerQuery) ||
      (item.description?.toLowerCase().includes(lowerQuery) ?? false),
  );

  return filtered.length > 0 ? filtered : [EMPTY_ITEM];
}

// info 清除缓存（项目列表变更时调用）
export function invalidateProjectListCache(): void {
  cachedProjects = null;
  loadingPromise = null;
}
