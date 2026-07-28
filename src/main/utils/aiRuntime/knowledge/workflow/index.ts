// info 知识库工作流模块导出

export { KnowledgeWorkflowService } from './KnowledgeWorkflowService';
export { KnowledgeLockManager } from './KnowledgeLockManager';

export {
  WorkflowJobType,
  type WorkflowJob,
  type WorkflowJobHandler,
  type WorkflowJobResult,
  type WorkflowExecutionContext,
  type WorkflowEvent,
  type WorkflowEventListener,
  type KnowledgeSourcePlan,
  type KnowledgeConflictStrategy,
  type KnowledgeProgressDetail,
  buildIdempotencyKey,
} from './types';

export {
  registerHandlerFactory,
  getHandlerFactory,
  getAllHandlerTypes,
  clearHandlerFactories,
} from './handlers/types';

// info 导入所有处理器（side-effect 注册）
import './handlers/index';