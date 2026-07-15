// info 消息思考链工具函数 - 从 parts 构建 ThoughtChain 节点列表
// info 供 BubbleContent 和 SubagentBlock 共用

// info ThoughtChain 构建逻辑已统一到 XToolChain 目录
// info 此文件保留 re-export 以兼容现有 import 路径
export {
  buildThoughtChainItems as buildThoughtChainItemsFromParts,
} from '../components/XToolChain/buildThoughtChainItems';
