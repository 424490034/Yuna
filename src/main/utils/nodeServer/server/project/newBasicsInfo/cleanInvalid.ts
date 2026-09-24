import fs from 'fs';
import { refreshTrayRegister } from '../../../../tray';
import { ProjectEventTrack } from '../../../store/eventTrack/project';
import { BasicsProject } from '../../../store/project/basicsProject';
import { ProjectModel } from '../../../types/project/basicsTypes';

// info 一键清理失效项目响应
export type CleanInvalidProjectResponse = {
  count: number;
};

// info 校验单个路径是否有效
const isValidPath = (path?: string | null) => {
  try {
    return !!path && fs.existsSync(path);
  } catch {
    return false;
  }
};

// info 校验项目路径是否有效 本地路径与项目路径任一存在即视为有效
const isValidProject = (project: ProjectModel) => {
  return isValidPath(project.projectLocalPath) || isValidPath(project.projectPath);
};

export default async function (): Promise<CleanInvalidProjectResponse> {
  // info 查询全部已保存项目
  const { list } = await BasicsProject.query({
    page: 1,
    pageSize: Number.MAX_SAFE_INTEGER,
    noDetail: false,
  });

  // info 过滤出路径失效的项目
  const invalidProjects = list.filter((project) => !isValidProject(project));

  // info 逐个清理失效项目 删除埋点与项目数据
  for (const project of invalidProjects) {
    await ProjectEventTrack.removeProjectTrack(project.id);

    await BasicsProject.remove(project.id);
  }

  // info 存在清理动作时刷新托盘
  if (invalidProjects.length) {
    await refreshTrayRegister();
  }

  return {
    count: invalidProjects.length,
  };
}
