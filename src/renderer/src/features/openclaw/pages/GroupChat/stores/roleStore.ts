/**
 * 角色配置 Store
 * 管理角色列表、绑定关系、模板数据等状态
 */
import { create } from 'zustand';
import type { RoleDefinition, AgentBinding, RoleTemplate } from '../types/role';

/* 角色Store状态接口 */
interface RoleState {
  /* 角色列表 */
  roles: RoleDefinition[];
  /* 当前选中角色ID */
  selectedRoleId: string | null;
  /* 角色模板列表 */
  templates: RoleTemplate[];
  /* 当前房间绑定列表 */
  bindings: AgentBinding[];
  /* 加载状态 */
  loading: boolean;
  /* 错误信息 */
  error: string | null;
  /* 是否显示角色编辑对话框 */
  isRoleEditorVisible: boolean;
  /* 是否显示Agent绑定对话框 */
  isAgentBindDialogVisible: boolean;
  /* 是否显示仓库导入对话框 */
  isRepoImportDialogVisible: boolean;
  /* 编辑中的角色ID（null表示新建） */
  editingRoleId: string | null;

  /* 设置角色列表 */
  setRoles: (roles: RoleDefinition[]) => void;
  /* 设置选中角色 */
  setSelectedRoleId: (id: string | null) => void;
  /* 设置模板列表 */
  setTemplates: (templates: RoleTemplate[]) => void;
  /* 设置绑定列表 */
  setBindings: (bindings: AgentBinding[]) => void;
  /* 设置加载状态 */
  setLoading: (loading: boolean) => void;
  /* 设置错误信息 */
  setError: (error: string | null) => void;
  /* 显示角色编辑对话框 */
  showRoleEditor: (roleId?: string | null) => void;
  /* 隐藏角色编辑对话框 */
  hideRoleEditor: () => void;
  /* 显示Agent绑定对话框 */
  showAgentBindDialog: () => void;
  /* 隐藏Agent绑定对话框 */
  hideAgentBindDialog: () => void;
  /* 显示仓库导入对话框 */
  showRepoImportDialog: () => void;
  /* 隐藏仓库导入对话框 */
  hideRepoImportDialog: () => void;
  /* 添加角色到列表 */
  addRole: (role: RoleDefinition) => void;
  /* 更新列表中的角色 */
  updateRoleInList: (id: string, updates: Partial<RoleDefinition>) => void;
  /* 从列表中移除角色 */
  removeRole: (id: string) => void;
  /* 添加绑定到列表 */
  addBinding: (binding: AgentBinding) => void;
  /* 从列表中移除绑定 */
  removeBinding: (bindingId: string) => void;
  /* 更新列表中的绑定 */
  updateBindingInList: (bindingId: string, updates: Partial<AgentBinding>) => void;
  /* 清除错误 */
  clearError: () => void;
}

/* 角色Store */
export const useRoleStore = create<RoleState>((set) => ({
  roles: [],
  selectedRoleId: null,
  templates: [],
  bindings: [],
  loading: false,
  error: null,
  isRoleEditorVisible: false,
  isAgentBindDialogVisible: false,
  isRepoImportDialogVisible: false,
  editingRoleId: null,

  setRoles: (roles) => set({ roles }),
  setSelectedRoleId: (id) => set({ selectedRoleId: id }),
  setTemplates: (templates) => set({ templates }),
  setBindings: (bindings) => set({ bindings }),
  setLoading: (loading) => set({ loading }),
  setError: (error) => set({ error }),
  showRoleEditor: (roleId) => set({ isRoleEditorVisible: true, editingRoleId: roleId ?? null }),
  hideRoleEditor: () => set({ isRoleEditorVisible: false, editingRoleId: null }),
  showAgentBindDialog: () => set({ isAgentBindDialogVisible: true }),
  hideAgentBindDialog: () => set({ isAgentBindDialogVisible: false }),
  showRepoImportDialog: () => set({ isRepoImportDialogVisible: true }),
  hideRepoImportDialog: () => set({ isRepoImportDialogVisible: false }),
  addRole: (role) => set((state) => ({ roles: [...state.roles, role] })),
  updateRoleInList: (id, updates) => set((state) => ({
    roles: state.roles.map((r) => r.id === id ? { ...r, ...updates } : r),
  })),
  removeRole: (id) => set((state) => ({
    roles: state.roles.filter((r) => r.id !== id),
    selectedRoleId: state.selectedRoleId === id ? null : state.selectedRoleId,
  })),
  addBinding: (binding) => set((state) => ({ bindings: [...state.bindings, binding] })),
  removeBinding: (bindingId) => set((state) => ({
    bindings: state.bindings.filter((b) => b.id !== bindingId),
  })),
  updateBindingInList: (bindingId, updates) => set((state) => ({
    bindings: state.bindings.map((b) => b.id === bindingId ? { ...b, ...updates } : b),
  })),
  clearError: () => set({ error: null }),
}));
