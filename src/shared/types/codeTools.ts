// info 操作结果类型
// info 与 cherry-studio 的 src/shared/types/codeTools.ts 对齐
// info 用于表示 IPC 操作的成功/失败结果

// info 操作结果：成功或失败（带错误消息）
export type OperationResult = { success: true } | { success: false; message: string };