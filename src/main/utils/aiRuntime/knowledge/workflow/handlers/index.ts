// info 知识库工作流处理器 barrel 导出

export { registerHandlerFactory, getHandlerFactory, getAllHandlerTypes, clearHandlerFactories } from './types';

export { createPrepareRootHandler } from './prepareRootHandler';
export { createIndexDocumentsHandler } from './indexDocumentsHandler';
export { createCheckFileProcessingHandler } from './checkFileProcessingHandler';
export { createDeleteSubtreeHandler } from './deleteSubtreeHandler';
export { createReindexSubtreeHandler } from './reindexSubtreeHandler';

// info 注册所有处理器
import './prepareRootHandler';
import './indexDocumentsHandler';
import './checkFileProcessingHandler';
import './deleteSubtreeHandler';
import './reindexSubtreeHandler';