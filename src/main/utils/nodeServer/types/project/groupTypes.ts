/**
 * info 项目集数据类型集合
 */

// info 项目集主表模型
export type ProjectGroupModel = {
  id: number;
  name: string; // desc 项目集名称（允许重名）
  description?: string; // desc 描述（可空）
  isTop?: number; // info 置顶（与项目主表一致，预留）
  createTime?: number;
  updateTime?: number;
};

// info 项目集成员关联表模型
export type GroupMemberModel = {
  id: number;
  groupId: number; // desc 所属项目集 id
  projectId: number; // desc 成员项目 id
  remark: string; // desc 绑定说明（≤200 字，模型上下文补充用）
  role: string; // desc 角色类型（预置枚举值或自定义文本，≤50 字）
  sort: number; // info 组内排序
};

// info 成员录入项（创建/编辑入参）
export type GroupMemberInput = {
  projectId: number;
  remark: string;
  role: string;
  sort?: number;
};

// info 创建项目集请求
export type CreateProjectGroupRequest = {
  name: string;
  description?: string;
  members?: GroupMemberInput[];
};

// info 编辑项目集请求（members 全量覆盖）
export type EditProjectGroupRequest = CreateProjectGroupRequest & {
  id: number;
};

// info 分页查询请求
export type QueryProjectGroupRequest = {
  page?: number;
  pageSize?: number;
  keyword?: string;
};

// info 详情请求
export type ProjectGroupDetailRequest = {
  id: number;
};

// info 删除请求
export type ProjectGroupDelRequest = {
  id: number;
};

// info 列表项（含聚合信息）
export type ProjectGroupListItem = ProjectGroupModel & {
  memberCount: number;
  typeIcons: string[]; // desc 成员项目类型集合（去重）
};

// info 分页查询响应
export type QueryProjectGroupResponse = {
  list: ProjectGroupListItem[];
  page: number;
  pageSize: number;
  total: number;
};

// info 详情成员（成员字段 + 项目摘要）
export type ProjectGroupDetailMember = GroupMemberModel & {
  projectName: string;
  projectType: string;
  projectLocalPath: string;
};

// info 详情响应
export type ProjectGroupDetailResponse = ProjectGroupModel & {
  members: ProjectGroupDetailMember[];
};

// info 置顶切换请求（独立接口，避免 edit 全量覆盖误清成员）
export type TopProjectGroupRequest = {
  id: number;
  isTop: 0 | 1;
};
