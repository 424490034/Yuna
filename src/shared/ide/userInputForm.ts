/**
 * 用户输入提问表单的纯逻辑统一出口：类型、字段归一化、答案构建与校验。
 * 主进程与渲染进程共用同一套语义，保证前端即时提示与后端权威校验保持一致。
 */
export * from './userInputFormTypes';
export * from './userInputFormSchema';
export * from './userInputFormBuild';
export * from './userInputFormValidation';
