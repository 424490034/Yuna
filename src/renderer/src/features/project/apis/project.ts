import { DelProjectRequest } from '../../../../../main/utils/nodeServer/server/project/newBasicsInfo/del';
import {
  ProjectDetailRequest,
  ProjectDetailResponse,
} from '../../../../../main/utils/nodeServer/server/project/newBasicsInfo/detail';
import { EditProjectRequest } from '../../../../../main/utils/nodeServer/server/project/newBasicsInfo/edit';
import { EditQuickStartConfigRequest } from '../../../../../main/utils/nodeServer/server/project/newBasicsInfo/editQuickStartConfig';
import {
  QueryProjectListRequest,
  QueryProjectListResponse,
} from '../../../../../main/utils/nodeServer/server/project/newBasicsInfo/query';
import { QueryOrderOptionsRequest } from '../../../../../main/utils/nodeServer/server/project/newBasicsInfo/queryOrderOptions';
import { QueryProjectPackageRequest } from '../../../../../main/utils/nodeServer/server/project/newBasicsInfo/queryPackage';
import { ProjectTopRequest } from '../../../../../main/utils/nodeServer/server/project/newBasicsInfo/top';
import { ProjectFilterKeys } from '../../../../../main/utils/nodeServer/types';
import {
  CreateProjectInfo,
  LocalProjectInfo,
} from '../../../../../main/utils/nodeServer/types/project/basicsTypes';
import { CreateProjectRequest } from '../../../../../main/utils/nodeServer/types/project/createTypes';
import {
  CreateProjectGroupRequest,
  EditProjectGroupRequest,
  ProjectGroupDetailRequest,
  ProjectGroupDetailResponse,
  ProjectGroupDelRequest,
  QueryProjectGroupRequest,
  QueryProjectGroupResponse,
  TopProjectGroupRequest,
} from '../../../../../main/utils/nodeServer/types/project/groupTypes';
import { BasicsStatResponse } from '../../../../../main/utils/nodeServer/types/project/statistics';
import { NodeIPCServerUrl } from '../../../consts/request';
import { usePageRequest } from '../../../hooks/usePageRequest';
import { useRequest } from '../../../hooks/useRequest';
import { PackageJson } from '../../../types';

export type GetCreateProjectInfoRequest = {
  gitPath: string;
  localPath: string;
};

// info 查询项目列表
export const useProjectList = (pageSize = 20) =>
  usePageRequest<QueryProjectListResponse, QueryProjectListRequest>({
    url: NodeIPCServerUrl.ProjectList,
    method: 'post',
    data: {
      page: 1,
      pageSize,
    },
  });

// info 获取项目git 基础信息等
export const useGetCreateProjectInfo = () =>
  useRequest<CreateProjectInfo, GetCreateProjectInfoRequest>(
    {
      url: NodeIPCServerUrl.ProjectNewBasicsInfoGet,
      method: 'post',
    },
    { manual: true },
  );

// info 移除项目
export const useRemoveProject = () =>
  useRequest<void, DelProjectRequest>(
    {
      url: NodeIPCServerUrl.DelProject,
      method: 'post',
    },
    { manual: true },
  );

// info 查询项目详情
export const useProject = (id: number) =>
  useRequest<ProjectDetailResponse, ProjectDetailRequest>(
    {
      url: NodeIPCServerUrl.ProjectDetail,
      method: 'post',
      data: {
        id,
      },
    },
    {
      manual: !id,
    },
  );

// info 创建项目
export const useCreateProject = () =>
  useRequest<void, CreateProjectRequest>(
    {
      url: NodeIPCServerUrl.CreateProject,
      method: 'post',
    },
    { manual: true },
  );

type BasicsStatRequest = {
  type: ProjectFilterKeys;
};

// info 基础项目统计数据
export const useBasicsProjectStat = () =>
  useRequest<BasicsStatResponse, BasicsStatRequest>({
    url: NodeIPCServerUrl.BasicsProjectStat,
    method: 'post',
    data: {
      type: ProjectFilterKeys.Week,
    },
  });

export type GetLocalProjectInfoRequest = {
  localPath: string;
};

// info 本地项目基础信息
export const useGetLocalProjectInfo = () =>
  useRequest<LocalProjectInfo, GetLocalProjectInfoRequest>(
    {
      url: NodeIPCServerUrl.ProjectLocalBasicsInfoGet,
      method: 'post',
    },
    { manual: true },
  );

export type ProjectOrderOptions = {
  label: string;
  value: string;
  disabled: boolean;
};

// info 查询项目快捷指令枚举
export const useGetProjectOrderOptions = (id: number) =>
  useRequest<ProjectOrderOptions[], QueryOrderOptionsRequest>({
    url: NodeIPCServerUrl.ProjectOrderOptions,
    method: 'post',
    data: {
      id,
    },
  });

// info 查询项目对应package
export const useGetProjectPackage = (id: number) =>
  useRequest<PackageJson, QueryProjectPackageRequest>({
    url: NodeIPCServerUrl.ProjectPackage,
    method: 'post',
    data: {
      id,
    },
  });

// info 查询项目对应package
export const useEditProjectQuickStartConfig = () =>
  useRequest<void, EditQuickStartConfigRequest>(
    {
      url: NodeIPCServerUrl.EditProjectQuickStartConfig,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 修改对应项目信息
export const useEditProject = () =>
  useRequest<void, EditProjectRequest>(
    {
      url: NodeIPCServerUrl.EditProject,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 项目置顶状态
export const useProjectTop = () =>
  useRequest<void, ProjectTopRequest>(
    {
      url: NodeIPCServerUrl.ProjectTop,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// ====== 项目集 ======

// info 分页查询项目集列表（含 memberCount/typeIcons 聚合）
export const useProjectGroupList = (pageSize = 20) =>
  usePageRequest<QueryProjectGroupResponse, QueryProjectGroupRequest>({
    url: NodeIPCServerUrl.ProjectGroupQuery,
    method: 'post',
    data: {
      page: 1,
      pageSize,
    },
  });

// info 查询项目集详情（成员含项目摘要）
export const useProjectGroupDetail = (id: number) =>
  useRequest<ProjectGroupDetailResponse, ProjectGroupDetailRequest>(
    {
      url: NodeIPCServerUrl.ProjectGroupDetail,
      method: 'post',
      data: {
        id,
      },
    },
    {
      manual: !id,
    },
  );

// info 创建项目集
export const useCreateProjectGroup = () =>
  useRequest<{ id: number }, CreateProjectGroupRequest>(
    {
      url: NodeIPCServerUrl.ProjectGroupCreate,
      method: 'post',
    },
    { manual: true },
  );

// info 编辑项目集（members 全量覆盖）
export const useEditProjectGroup = () =>
  useRequest<{ ok: boolean }, EditProjectGroupRequest>(
    {
      url: NodeIPCServerUrl.ProjectGroupEdit,
      method: 'post',
    },
    { manual: true },
  );

// info 删除项目集（仅解除绑定）
export const useDelProjectGroup = () =>
  useRequest<{ ok: boolean }, ProjectGroupDelRequest>(
    {
      url: NodeIPCServerUrl.ProjectGroupDel,
      method: 'post',
    },
    { manual: true },
  );

// info 置顶/取消置顶项目集
export const useTopProjectGroup = () =>
  useRequest<{ ok: boolean }, TopProjectGroupRequest>(
    {
      url: NodeIPCServerUrl.ProjectGroupTop,
      method: 'post',
    },
    { manual: true },
  );
