// info [P4 待删除] 当前无引用：Edge 侧栏模型选择已由 yuna 面板承载，保留至 P4 清理
// info Edge 模型选择 Hook（代理到通用 useModelSelection）
// info 保留此文件以保持 Edge 模块的导入路径一致性
// info 如需 Edge 特有的模型管理逻辑，可在此扩展
export { useModelSelection as useEdgeModelSelection } from '../../../../openclaw/hooks/useModelSelection';
export type { ModelSelectionResult as EdgeModelSelectionResult } from '../../../../openclaw/hooks/useModelSelection';
