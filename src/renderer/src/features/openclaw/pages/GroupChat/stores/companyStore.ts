/**
 * 公司创建与配置 Store
 * Zustand状态管理，含公司列表、当前公司、模板、编辑状态等
 */
import { create } from 'zustand';
import type { Company, CompanyTemplate } from '../types/company';

/* 公司Store状态 */
interface CompanyState {
  /* 公司列表 */
  companies: Company[];
  /* 总数 */
  total: number;
  /* 当前选中公司ID */
  activeCompanyId: string | null;
  /* 模板列表 */
  templates: CompanyTemplate[];
  /* 加载状态 */
  loading: boolean;
  /* 错误信息 */
  error: string | null;
  /* 搜索关键词 */
  searchKeyword: string;
  /* 编辑弹窗可见 */
  isCompanyEditorVisible: boolean;
  /* 编辑中的公司ID（null=新建） */
  editingCompanyId: string | null;

  /* 设置公司列表 */
  setCompanies: (companies: Company[]) => void;
  /* 设置总数 */
  setTotal: (total: number) => void;
  /* 设置当前选中公司 */
  setActiveCompanyId: (id: string | null) => void;
  /* 设置模板列表 */
  setTemplates: (templates: CompanyTemplate[]) => void;
  /* 设置加载状态 */
  setLoading: (loading: boolean) => void;
  /* 设置错误信息 */
  setError: (error: string | null) => void;
  /* 设置搜索关键词 */
  setSearchKeyword: (keyword: string) => void;
  /* 显示编辑弹窗 */
  showCompanyEditor: (companyId?: string | null) => void;
  /* 隐藏编辑弹窗 */
  hideCompanyEditor: () => void;
  /* 添加公司到列表 */
  addCompany: (company: Company) => void;
  /* 更新列表中的公司 */
  updateCompanyInList: (id: string, updates: Partial<Company>) => void;
  /* 从列表中移除公司 */
  removeCompany: (id: string) => void;
  /* 清空错误 */
  clearError: () => void;
}

/* 公司Store */
export const useCompanyStore = create<CompanyState>((set) => ({
  companies: [],
  total: 0,
  activeCompanyId: null,
  templates: [],
  loading: false,
  error: null,
  searchKeyword: '',
  isCompanyEditorVisible: false,
  editingCompanyId: null,

  setCompanies: (companies) => set({ companies }),
  setTotal: (total) => set({ total }),
  setActiveCompanyId: (id) => set({ activeCompanyId: id }),
  setTemplates: (templates) => set({ templates }),
  setLoading: (loading) => set({ loading }),
  setError: (error) => set({ error }),
  setSearchKeyword: (keyword) => set({ searchKeyword: keyword }),
  showCompanyEditor: (companyId) => set({ isCompanyEditorVisible: true, editingCompanyId: companyId ?? null }),
  hideCompanyEditor: () => set({ isCompanyEditorVisible: false, editingCompanyId: null }),
  addCompany: (company) => set((state) => ({ companies: [...state.companies, company] })),
  updateCompanyInList: (id, updates) => set((state) => ({
    companies: state.companies.map((c) => c.id === id ? { ...c, ...updates } : c),
  })),
  removeCompany: (id) => set((state) => ({
    companies: state.companies.filter((c) => c.id !== id),
    activeCompanyId: state.activeCompanyId === id ? null : state.activeCompanyId,
  })),
  clearError: () => set({ error: null }),
}));
