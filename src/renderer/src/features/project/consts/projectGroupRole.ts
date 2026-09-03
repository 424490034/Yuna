// info 项目集成员角色常量（预置枚举 + 自定义输入，主进程仅校验非空与长度）

// info 预置角色选项（value 直接入库）
export const ProjectGroupRoleOptions = [
  { label: '前端', value: 'frontend' },
  { label: '后端', value: 'backend' },
  { label: '微服务', value: 'microservice' },
  { label: '网关', value: 'gateway' },
  { label: '数据库', value: 'database' },
  { label: '移动端', value: 'mobile' },
  { label: '工具库', value: 'toolkit' },
  { label: '其他', value: 'other' },
] as const;

// info 自定义角色的哨兵 value（Select 选中它时切换为自由输入）
export const PROJECT_GROUP_ROLE_CUSTOM = '__custom__';

// info 根据角色值反查展示名（自定义值原样展示）
export const projectGroupRoleLabel = (role: string): string => {
  // info 预置枚举命中则取 label
  const hit = ProjectGroupRoleOptions.find((option) => option.value === role);
  return hit ? hit.label : role;
};
