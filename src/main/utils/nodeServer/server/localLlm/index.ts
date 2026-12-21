/**
 * 本地 LLM 管理路由绑定到进程级主进程服务。
 */

import { getOrCreateLocalLlmService } from '../../../localLlm/LocalLlmServiceRuntime';
import { createLocalLlmHandlers } from './handlers';

// 使用进程级服务创建的处理器集合
const handlers = createLocalLlmHandlers(() => getOrCreateLocalLlmService());

// 读取当前快照
export const localLlmSnapshotHandler = handlers.snapshot;
// 选择并保存模块
export const localLlmSelectModuleHandler = handlers.selectModule;
// 清除模块配置
export const localLlmClearModuleHandler = handlers.clearModule;
// 重新扫描模型目录
export const localLlmScanModelsHandler = handlers.scanModels;
// 按加载预设估算显存占用
export const localLlmModelsEstimateHandler = handlers.estimateMemory;
// 加载模型实例
export const localLlmLoadInstanceHandler = handlers.loadInstance;
// 卸载模型实例
export const localLlmUnloadInstanceHandler = handlers.unloadInstance;
// 读取可安装模块版本
export const localLlmDistributionListHandler = handlers.distributionList;
// 安装并激活模块
export const localLlmInstallModuleHandler = handlers.installModule;
// 读取最近修改的模块日志尾部
export const localLlmLogTailHandler = handlers.logTail;
// 读取本地网关最近请求用量
export const localLlmGatewayRequestLogHandler = handlers.gatewayRequestLog;
// 搜索 Hugging Face 上的 GGUF 仓库
export const localLlmDiscoverModelsHandler = handlers.discoverModels;
// 读取 Hugging Face 仓库的 GGUF 文件详情
export const localLlmDiscoverFilesHandler = handlers.discoverFiles;
// 开始下载 Discover 中的 GGUF 文件
export const localLlmDiscoverDownloadHandler = handlers.downloadDiscoverFile;
// 查询 Discover 下载任务状态
export const localLlmDiscoverDownloadStatusHandler = handlers.downloadDiscoverStatus;
// 取消 Discover 下载任务
export const localLlmDiscoverDownloadCancelHandler = handlers.cancelDiscoverDownload;
// 检查已下载模型是否有远端更新
export const localLlmDiscoverModelUpdatesHandler = handlers.checkModelUpdates;
// 对已加载本地模型跑一次简短速度测试
export const localLlmBenchmarkHandler = handlers.benchmark;
// 自动查找可放下的最大 GPU 层数
export const localLlmAutoGpuLayersHandler = handlers.autoGpuLayers;
// 开始 GGUF 量化任务
export const localLlmQuantizeHandler = handlers.quantizeModel;
// 查询 GGUF 量化任务状态
export const localLlmQuantizeStatusHandler = handlers.quantizeStatus;
// 取消 GGUF 量化任务
export const localLlmQuantizeCancelHandler = handlers.cancelQuantize;
// 从文本生成 imatrix
export const localLlmGenerateImatrixHandler = handlers.generateImatrix;
// 查询 imatrix 生成任务状态
export const localLlmImatrixStatusHandler = handlers.imatrixStatus;
// 取消 imatrix 生成任务
export const localLlmImatrixCancelHandler = handlers.cancelImatrix;
// 把 HF 模型目录转换为 GGUF
export const localLlmConvertHfToGgufHandler = handlers.convertHfToGguf;
// 查询 HF 转 GGUF 任务状态
export const localLlmConvertHfStatusHandler = handlers.convertHfStatus;
// 取消 HF 转 GGUF 任务
export const localLlmConvertHfCancelHandler = handlers.cancelHfConvert;
// 读取自定义 llama.cpp 构建目录
export const localLlmLlamaBuildHandler = handlers.getLlamaBuild;
// 设置或清除自定义 llama.cpp 构建目录
export const localLlmLlamaBuildSetHandler = handlers.setLlamaBuild;
// 读取某个模型固定的 llama.cpp 构建目录
export const localLlmModelBuildHandler = handlers.getModelBuild;
// 设置或清除某个模型固定的 llama.cpp 构建目录
export const localLlmModelBuildSetHandler = handlers.setModelBuild;
// 开始 GPU 层数加载参数扫描
export const localLlmGpuSweepHandler = handlers.gpuSweep;
// 查询 GPU 层数扫描状态
export const localLlmGpuSweepStatusHandler = handlers.gpuSweepStatus;
// 把 PEFT LoRA 目录转换为 GGUF 适配器
export const localLlmConvertLoraHandler = handlers.convertLoraToGguf;
// 查询 PEFT LoRA 转换任务状态
export const localLlmConvertLoraStatusHandler = handlers.convertLoraStatus;
// 取消 PEFT LoRA 转换任务
export const localLlmConvertLoraCancelHandler = handlers.cancelLoraConvert;
// 读取全部模型的按模式覆盖设置
export const localLlmModeDefaultsHandler = handlers.getModeDefaults;
// 设置或清除某模型某模式的覆盖设置
export const localLlmModeDefaultsSetHandler = handlers.setModeDefaults;
