/**
 * aria2 任务错误诊断入口
 */
export { classifyAria2TaskError, extractHttpStatus } from './classify';
export { sanitizeErrorDetail } from './sanitize';
export type {
  Aria2TaskErrorCategory,
  Aria2TaskErrorDiagnosis,
  Aria2TaskErrorInput,
} from './types';
