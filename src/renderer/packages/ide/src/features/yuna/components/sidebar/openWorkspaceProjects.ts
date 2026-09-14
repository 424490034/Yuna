/**
 * 打开工作区弹框 — 平台已配置项目数据源
 * 走 nodeServer 项目列表接口（/project/newBasicsInfo/query），
 * 取 projectName/projectLocalPath 作为弹框内可直接打开的工作区候选
 */
import { axiosInstance } from '../../../../config/setupAxios';

/** 平台项目选项（仅保留弹框所需字段） */
export type YunaProjectOption = {
	/** 项目 id */
	id: number;
	/** 项目名称 */
	name: string;
	/** 项目本地路径（打开工作区目标） */
	path: string;
};

/** 项目列表接口响应（仅声明所需字段） */
type ProjectListResponse = {
	list?: Array<{
		id: number;
		projectName?: string;
		projectLocalPath?: string;
	}>;
};

/** 平台项目列表接口地址（nodeServer 路由） */
const PROJECT_LIST_URL = '/project/newBasicsInfo/query';

/** 拉取平台已配置项目（无本地路径的项过滤；失败返回空数组由调用方展示空态） */
export async function loadYunaProjects(): Promise<YunaProjectOption[]> {
	try {
		const resp = await axiosInstance.post<ProjectListResponse>(PROJECT_LIST_URL, {
			page: 1,
			pageSize: 200,
		});
		const list = resp.data?.list ?? [];
		return list
			.map((item) =>
				item.projectLocalPath
					? {
							id: item.id,
							name: item.projectName || item.projectLocalPath,
							path: item.projectLocalPath,
						}
					: null,
			)
			.filter((item): item is YunaProjectOption => item !== null);
	} catch {
		return [];
	}
}
