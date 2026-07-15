// info PromptManager 页面类型定义

export interface Prompt {
  id: string;
  title: string;
  content: string;
  orderKey: string;
  createdAt: string;
  updatedAt: string;
}

// info 编辑弹窗表单数据
export interface PromptFormData {
  title: string;
  content: string;
}