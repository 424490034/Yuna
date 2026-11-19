/**
 * @jest-environment node
 */
// info 内置工具 MCP Server 单元测试
// info 覆盖 web_search/web_fetch/kb_search/kb_read/kb_list/kb_manage/generate_image 工具的核心逻辑

// info mock logger 避免 Electron 依赖链加载失败
jest.mock("../../../../../logger", () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock webSearchService
const mockSearchKeywords = jest.fn();
const mockFetchUrls = jest.fn();
jest.mock("../../../../../ai/tools/openclaw/web/WebSearchService", () => ({
  webSearchService: {
    searchKeywords: mockSearchKeywords,
    fetchUrls: mockFetchUrls,
  },
}));

// info mock AIKnowledgeStore
const mockGetKnowledgeList = jest.fn();
const mockGetKnowledgeDetail = jest.fn();
const mockGetItemsByBaseId = jest.fn();
const mockGetItemById = jest.fn();
const mockCreateItem = jest.fn();
const mockDeleteItem = jest.fn();
const mockGetChunksByItemId = jest.fn();
jest.mock("../../../../../nodeServer/store/ai/knowledge", () => ({
  AIKnowledgeStore: {
    getKnowledgeList: mockGetKnowledgeList,
    getKnowledgeDetail: mockGetKnowledgeDetail,
    getItemsByBaseId: mockGetItemsByBaseId,
    getItemById: mockGetItemById,
    createItem: mockCreateItem,
    deleteItem: mockDeleteItem,
    getChunksByItemId: mockGetChunksByItemId,
  },
}));

// info mock KnowledgeSearchService
const mockSearch = jest.fn();
jest.mock("../../../../../ai/tools/repository/KnowledgeSearchService", () => ({
  KnowledgeSearchService: {
    search: mockSearch,
  },
}));

// info mock EmbeddingService
const mockGenerateEmbedding = jest.fn();
jest.mock("../../../../../ai/tools/repository/EmbeddingService", () => ({
  EmbeddingService: {
    generateEmbedding: mockGenerateEmbedding,
  },
}));

// info mock reindexItem
const mockReindexItem = jest.fn();
jest.mock("../../../../../ai/tools/repository/ReindexService", () => ({
  reindexItem: mockReindexItem,
}));

// info mock KnowledgeLockManager
const mockRunExclusive = jest.fn();
jest.mock("../../../../core/KnowledgeLockManager", () => ({
  KnowledgeLockManager: {
    getInstance: jest.fn(() => ({
      runExclusive: mockRunExclusive,
    })),
  },
}));

// info mock AIControlModel
const mockQuery = jest.fn();
jest.mock("../../../../../nodeServer/store/ai/control", () => ({
  AIControlModel: {
    query: mockQuery,
  },
}));

// info mock SeedreamImageAgent
const mockGenerateImage = jest.fn();
jest.mock("../../../../../ai/aiImage/seedreamImage", () => ({
  SeedreamImageAgent: {
    getInstance: jest.fn(() => ({
      generateImage: mockGenerateImage,
    })),
  },
}));

// info mock 生成图片落盘（严禁真实网络；默认模拟下载失败回退原始 URL）
const mockPersistGeneratedImage = jest.fn();
jest.mock("../../../../ide/chat/generatedImageStoreService", () => ({
  persistGeneratedImage: (...args: unknown[]) => mockPersistGeneratedImage(...args),
}));

// info mock 精选站点抓取器批量入口(严禁真实网络)
const mockScrapeUrls = jest.fn();
jest.mock("../../../../../ai/tools/websearch/scrapers/registry", () => ({
  scrapeUrls: mockScrapeUrls,
}));

import {
  executeWebSearch,
  executeWebFetch,
  executeWebScrape,
  executeKbSearch,
  executeKbRead,
  executeKbList,
  executeKbManage,
  executeGenerateImage,
  createYunaBuiltinToolsServer,
  buildYunaBuiltinToolsGuidance,
  YUNA_BUILTIN_TOOL_NAMES,
  WEB_SEARCH_TOOL_NAME,
  WEB_FETCH_TOOL_NAME,
  KB_SEARCH_TOOL_NAME,
  KB_READ_TOOL_NAME,
  KB_LIST_TOOL_NAME,
  KB_MANAGE_TOOL_NAME,
  GENERATE_IMAGE_TOOL_NAME,
} from "../index";

// info 每个测试后清理 mock
afterEach(() => {
  jest.clearAllMocks();
  // info runExclusive 默认行为:直接执行传入函数
  mockRunExclusive.mockImplementation(
    async (_baseId: number, fn: () => Promise<unknown>) => fn(),
  );
});

// info ============ 常量测试 ============

describe("YunaBuiltinTools: 常量和指导函数", () => {
  it("YUNA_BUILTIN_TOOL_NAMES 包含全部 9 个工具名", () => {
    expect(YUNA_BUILTIN_TOOL_NAMES).toEqual([
      "web_search",
      "web_fetch",
      "web_scrape",
      "kb_search",
      "kb_read",
      "kb_list",
      "kb_manage",
      "generate_image",
      "report_artifacts",
    ]);
  });

  it("工具名常量值为字符串", () => {
    expect(WEB_SEARCH_TOOL_NAME).toBe("web_search");
    expect(WEB_FETCH_TOOL_NAME).toBe("web_fetch");
    expect(KB_SEARCH_TOOL_NAME).toBe("kb_search");
    expect(KB_READ_TOOL_NAME).toBe("kb_read");
    expect(KB_LIST_TOOL_NAME).toBe("kb_list");
    expect(KB_MANAGE_TOOL_NAME).toBe("kb_manage");
    expect(GENERATE_IMAGE_TOOL_NAME).toBe("generate_image");
  });

  it("buildYunaBuiltinToolsGuidance 返回包含工具名的指导段落", () => {
    const guidance = buildYunaBuiltinToolsGuidance();
    expect(guidance).toContain("web_search");
    expect(guidance).toContain("kb_search");
    expect(guidance).toContain("kb_manage");
    expect(guidance).toContain("generate_image");
  });
});

// info ============ web_search 测试 ============

describe("YunaBuiltinTools: executeWebSearch", () => {
  it("搜索成功返回结果 JSON", async () => {
    mockSearchKeywords.mockResolvedValue({
      results: [
        { title: "Result 1", url: "https://example.com/1", content: "内容 1" },
        { title: "Result 2", url: "https://example.com/2", content: "内容 2" },
      ],
    });

    const result = await executeWebSearch({ query: "测试查询" });

    expect(mockSearchKeywords).toHaveBeenCalledWith({ keywords: ["测试查询"] });
    const payload = JSON.parse(result.content[0].text);
    expect(payload.results).toHaveLength(2);
    expect(payload.results[0].title).toBe("Result 1");
  });

  it("搜索失败返回错误 JSON", async () => {
    mockSearchKeywords.mockRejectedValue(new Error("网络错误"));

    const result = await executeWebSearch({ query: "测试查询" });

    const payload = JSON.parse(result.content[0].text);
    expect(payload.error).toBe("网络错误");
  });
});

// info ============ web_fetch 测试 ============

describe("YunaBuiltinTools: executeWebFetch", () => {
  it("抓取成功返回结果 JSON", async () => {
    mockFetchUrls.mockResolvedValue({
      results: [
        { title: "Page", url: "https://example.com", content: "页面内容" },
      ],
    });

    const result = await executeWebFetch({ urls: ["https://example.com"] });

    expect(mockFetchUrls).toHaveBeenCalledWith({
      urls: ["https://example.com"],
    });
    const payload = JSON.parse(result.content[0].text);
    expect(payload.results).toHaveLength(1);
    expect(payload.results[0].title).toBe("Page");
  });

  it("抓取失败返回错误 JSON", async () => {
    mockFetchUrls.mockRejectedValue(new Error("抓取失败"));

    const result = await executeWebFetch({ urls: ["https://example.com"] });

    const payload = JSON.parse(result.content[0].text);
    expect(payload.error).toBe("抓取失败");
  });
});

// info ============ web_scrape 测试 ============

describe("YunaBuiltinTools: executeWebScrape", () => {
  it("抓取成功返回 results/failures JSON", async () => {
    // info 注入批量抓取结果
    mockScrapeUrls.mockResolvedValue({
      results: [
        {
          title: "React",
          url: "https://github.com/facebook/react",
          content: "仓库正文",
          fetchedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
      failures: [{ url: "https://example.com/gone", error: "HTTP 404" }],
    });

    const result = await executeWebScrape({
      urls: ["https://github.com/facebook/react", "https://example.com/gone"],
    });

    // info 断言调用透传与输出结构
    expect(mockScrapeUrls).toHaveBeenCalledWith([
      "https://github.com/facebook/react",
      "https://example.com/gone",
    ]);
    const payload = JSON.parse(result.content[0].text);
    expect(payload.results).toHaveLength(1);
    expect(payload.results[0].title).toBe("React");
    expect(payload.failures).toHaveLength(1);
    expect(payload.failures[0].error).toBe("HTTP 404");
  });

  it("超长正文按 maxLength 截断", async () => {
    // info 注入超长正文
    mockScrapeUrls.mockResolvedValue({
      results: [
        {
          title: "Long",
          url: "https://example.com/long",
          content: "x".repeat(500),
          fetchedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
      failures: [],
    });

    const result = await executeWebScrape({
      urls: ["https://example.com/long"],
      maxLength: 100,
    });

    const payload = JSON.parse(result.content[0].text);
    // info 截断后长度为上限 + 截断标记
    expect(payload.results[0].content.length).toBeLessThanOrEqual(110);
    expect(payload.results[0].content).toContain("已截断");
  });

  it("批量入口异常返回错误 JSON", async () => {
    // info 注入拒绝
    mockScrapeUrls.mockRejectedValue(new Error("批量抓取失败"));

    const result = await executeWebScrape({ urls: ["https://example.com"] });

    const payload = JSON.parse(result.content[0].text);
    expect(payload.error).toBe("批量抓取失败");
  });
});

// info ============ kb_search 测试 ============

describe("YunaBuiltinTools: executeKbSearch", () => {
  it("搜索成功返回结果列表", async () => {
    mockGetKnowledgeDetail.mockResolvedValue({
      id: 1,
      name: "测试库",
      searchMode: "keyword",
    });
    mockSearch.mockResolvedValue([
      {
        itemName: "文档 1",
        content: "内容",
        score: 0.9,
        itemPath: "/path/1",
        baseId: 1,
        itemId: "item-1",
      },
    ]);

    const result = await executeKbSearch({
      knowledgeBaseId: 1,
      query: "关键词",
      documentCount: 5,
    });

    const payload = JSON.parse(result.content[0].text);
    expect(payload.results).toHaveLength(1);
    expect(payload.results[0].title).toBe("文档 1");
    expect(payload.results[0].itemId).toBe("item-1");
  });

  it("知识库不存在返回错误", async () => {
    mockGetKnowledgeDetail.mockResolvedValue(null);

    const result = await executeKbSearch({
      knowledgeBaseId: 999,
      query: "关键词",
    });

    const payload = JSON.parse(result.content[0].text);
    expect(payload.error).toContain("未找到ID为 999 的知识库");
  });

  it("向量模式生成查询向量", async () => {
    mockGetKnowledgeDetail.mockResolvedValue({
      id: 1,
      name: "向量库",
      searchMode: "hybrid",
      embeddingModelId: "model-1",
    });
    mockGenerateEmbedding.mockResolvedValue([0.1, 0.2, 0.3]);
    mockSearch.mockResolvedValue([]);

    await executeKbSearch({ knowledgeBaseId: 1, query: "向量查询" });

    expect(mockGenerateEmbedding).toHaveBeenCalledWith("model-1", "向量查询");
  });

  it("搜索抛出异常返回错误 JSON", async () => {
    mockRunExclusive.mockRejectedValue(new Error("锁超时"));

    const result = await executeKbSearch({ knowledgeBaseId: 1, query: "查询" });

    const payload = JSON.parse(result.content[0].text);
    expect(payload.error).toBe("锁超时");
  });
});

// info ============ kb_read 测试 ============

describe("YunaBuiltinTools: executeKbRead", () => {
  it("读取成功返回分页内容", async () => {
    mockGetItemById.mockResolvedValue({
      id: "item-1",
      name: "文档",
      baseId: 1,
    });
    mockGetChunksByItemId.mockResolvedValue([{ content: "这是文档内容" }]);

    const result = await executeKbRead({
      knowledgeBaseId: 1,
      itemId: "item-1",
      page: 1,
    });

    const payload = JSON.parse(result.content[0].text);
    expect(payload.itemId).toBe("item-1");
    expect(payload.itemName).toBe("文档");
    expect(payload.content).toBe("这是文档内容");
    expect(payload.page).toBe(1);
    expect(payload.totalPages).toBe(1);
    expect(payload.hasNext).toBe(false);
  });

  it("知识项不存在返回错误", async () => {
    mockGetItemById.mockResolvedValue(undefined);

    const result = await executeKbRead({
      knowledgeBaseId: 1,
      itemId: "no-such",
    });

    const payload = JSON.parse(result.content[0].text);
    expect(payload.error).toContain("未找到知识项");
  });

  it("知识项不属于指定知识库返回错误", async () => {
    mockGetItemById.mockResolvedValue({
      id: "item-1",
      name: "文档",
      baseId: 2,
    });

    const result = await executeKbRead({
      knowledgeBaseId: 1,
      itemId: "item-1",
    });

    const payload = JSON.parse(result.content[0].text);
    expect(payload.error).toContain("不属于");
  });

  it("grep 过滤仅返回包含关键词的行", async () => {
    mockGetItemById.mockResolvedValue({
      id: "item-1",
      name: "文档",
      baseId: 1,
    });
    mockGetChunksByItemId.mockResolvedValue([
      { content: "第一行包含关键词\n第二行不包含\n第三行关键词出现" },
    ]);

    const result = await executeKbRead({
      knowledgeBaseId: 1,
      itemId: "item-1",
      grep: "关键词",
    });

    const payload = JSON.parse(result.content[0].text);
    expect(payload.content).toContain("第一行");
    expect(payload.content).not.toContain("第二行");
    expect(payload.content).toContain("第三行");
  });

  it("无内容的知识项返回错误", async () => {
    mockGetItemById.mockResolvedValue({
      id: "item-1",
      name: "空文档",
      baseId: 1,
    });
    mockGetChunksByItemId.mockResolvedValue([]);

    const result = await executeKbRead({
      knowledgeBaseId: 1,
      itemId: "item-1",
    });

    const payload = JSON.parse(result.content[0].text);
    expect(payload.error).toContain("没有内容");
  });
});

// info ============ kb_list 测试 ============

describe("YunaBuiltinTools: executeKbList", () => {
  it("不提供 repositoryId 返回所有知识库列表", async () => {
    mockGetKnowledgeList.mockResolvedValue({
      list: [
        {
          id: 1,
          name: "库 1",
          description: "描述",
          status: "completed",
          documentCount: 5,
        },
        {
          id: 2,
          name: "库 2",
          description: "",
          status: "completed",
          documentCount: 0,
        },
      ],
    });

    const result = await executeKbList({});

    const payload = JSON.parse(result.content[0].text);
    expect(payload.knowledgeBases).toHaveLength(2);
    expect(payload.knowledgeBases[0].name).toBe("库 1");
  });

  it("提供 repositoryId 返回知识库详情和知识项列表", async () => {
    mockGetKnowledgeDetail.mockResolvedValue({
      id: 1,
      name: "测试库",
      description: "描述",
      status: "completed",
      documentCount: 2,
    });
    mockGetItemsByBaseId.mockResolvedValue([
      {
        id: "item-1",
        name: "文档 1",
        path: "/1",
        status: "completed",
        chunkCount: 3,
      },
    ]);

    const result = await executeKbList({ repositoryId: "1" });

    const payload = JSON.parse(result.content[0].text);
    expect(payload.knowledgeBase.name).toBe("测试库");
    expect(payload.items).toHaveLength(1);
    expect(payload.items[0].name).toBe("文档 1");
  });

  it("无效的 repositoryId 返回错误", async () => {
    const result = await executeKbList({ repositoryId: "abc" });

    const payload = JSON.parse(result.content[0].text);
    expect(payload.error).toContain("无效的知识库ID");
  });

  it("知识库不存在返回错误", async () => {
    mockGetKnowledgeDetail.mockResolvedValue(null);

    const result = await executeKbList({ repositoryId: "999" });

    const payload = JSON.parse(result.content[0].text);
    expect(payload.error).toContain("未找到ID为 999 的知识库");
  });
});

// info ============ kb_manage 测试 ============

describe("YunaBuiltinTools: executeKbManage", () => {
  beforeEach(() => {
    mockGetKnowledgeDetail.mockResolvedValue({
      id: 1,
      name: "测试库",
      rootPath: "/root",
    });
  });

  it("add 操作创建知识项并触发索引", async () => {
    mockCreateItem.mockResolvedValue({ id: "item-new" });
    mockReindexItem.mockResolvedValue(undefined);

    const result = await executeKbManage({
      action: "add",
      knowledgeBaseId: 1,
      filePath: "docs/readme.md",
    });

    expect(mockCreateItem).toHaveBeenCalledWith(
      expect.objectContaining({
        baseId: 1,
        type: "file",
        name: "readme.md",
      }),
    );
    expect(mockReindexItem).toHaveBeenCalled();
    const payload = JSON.parse(result.content[0].text);
    expect(payload.action).toBe("add");
    expect(payload.success).toBe(true);
  });

  it("add 操作缺少 filePath 返回错误", async () => {
    const result = await executeKbManage({
      action: "add",
      knowledgeBaseId: 1,
    });

    const payload = JSON.parse(result.content[0].text);
    expect(payload.error).toContain("add 操作需要 filePath 参数");
  });

  it("delete 操作删除知识项", async () => {
    mockGetItemById.mockResolvedValue({
      id: "item-1",
      name: "文档",
      baseId: 1,
    });
    mockDeleteItem.mockResolvedValue(undefined);

    const result = await executeKbManage({
      action: "delete",
      knowledgeBaseId: 1,
      itemId: "item-1",
    });

    expect(mockDeleteItem).toHaveBeenCalledWith("item-1");
    const payload = JSON.parse(result.content[0].text);
    expect(payload.action).toBe("delete");
    expect(payload.success).toBe(true);
  });

  it("delete 操作缺少 itemId 返回错误", async () => {
    const result = await executeKbManage({
      action: "delete",
      knowledgeBaseId: 1,
    });

    const payload = JSON.parse(result.content[0].text);
    expect(payload.error).toContain("delete 操作需要 itemId 参数");
  });

  it("delete 操作知识项不属于该知识库返回错误", async () => {
    mockGetItemById.mockResolvedValue({
      id: "item-1",
      name: "文档",
      baseId: 2,
    });

    const result = await executeKbManage({
      action: "delete",
      knowledgeBaseId: 1,
      itemId: "item-1",
    });

    const payload = JSON.parse(result.content[0].text);
    expect(payload.error).toContain("不属于该知识库");
  });

  it("refresh 操作重新索引知识项", async () => {
    mockGetItemById.mockResolvedValue({
      id: "item-1",
      name: "文档",
      baseId: 1,
      path: "/path/1",
    });
    mockReindexItem.mockResolvedValue(undefined);

    const result = await executeKbManage({
      action: "refresh",
      knowledgeBaseId: 1,
      itemId: "item-1",
    });

    expect(mockReindexItem).toHaveBeenCalled();
    const payload = JSON.parse(result.content[0].text);
    expect(payload.action).toBe("refresh");
    expect(payload.success).toBe(true);
  });

  it("refresh 操作缺少 itemId 返回错误", async () => {
    const result = await executeKbManage({
      action: "refresh",
      knowledgeBaseId: 1,
    });

    const payload = JSON.parse(result.content[0].text);
    expect(payload.error).toContain("refresh 操作需要 itemId 参数");
  });

  it("知识库不存在返回错误", async () => {
    mockGetKnowledgeDetail.mockResolvedValue(null);

    const result = await executeKbManage({
      action: "add",
      knowledgeBaseId: 999,
      filePath: "test.md",
    });

    const payload = JSON.parse(result.content[0].text);
    expect(payload.error).toContain("未找到ID为 999 的知识库");
  });
});

// info ============ generate_image 测试 ============

describe("YunaBuiltinTools: executeGenerateImage", () => {
  beforeEach(() => {
    // info 默认下载失败：保留原始 URL，不触达真实网络
    mockPersistGeneratedImage.mockResolvedValue({
      ok: false,
      kind: "fetch-failed",
      detail: "offline",
    });
  });

  it("未配置 imageModelId 返回错误", async () => {
    mockQuery.mockReturnValue({ imageModelId: undefined });

    const result = await executeGenerateImage({ prompt: "一只猫" });

    const payload = JSON.parse(result.content[0].text);
    expect(payload.error).toContain("未配置图像生成模型");
  });

  it("配置后调用 SeedreamImageAgent 生成图像", async () => {
    mockQuery.mockReturnValue({ imageModelId: "doubao-seedream-4-0" });
    mockGenerateImage.mockResolvedValue({
      choices: [
        {
          message: {
            content: [
              { type: "text", text: "生成的图像" },
              {
                type: "image_url",
                image_url: { url: "https://example.com/img.png" },
              },
            ],
          },
        },
      ],
    });

    const result = await executeGenerateImage({ prompt: "一只猫" });

    expect(mockGenerateImage).toHaveBeenCalledWith({
      prompt: "一只猫",
      model: "doubao-seedream-4-0",
    });
    const payload = JSON.parse(result.content[0].text);
    expect(payload.success).toBe(true);
    expect(payload.images).toHaveLength(1);
    expect(payload.images[0]).toBe("https://example.com/img.png");
  });

  it("生成失败返回错误 JSON", async () => {
    mockQuery.mockReturnValue({ imageModelId: "doubao-seedream-4-0" });
    mockGenerateImage.mockRejectedValue(new Error("API 错误"));

    const result = await executeGenerateImage({ prompt: "一只猫" });

    const payload = JSON.parse(result.content[0].text);
    expect(payload.error).toBe("API 错误");
  });

  it("响应为 data 数组格式时正确提取 URL", async () => {
    mockQuery.mockReturnValue({ imageModelId: "dall-e-3" });
    mockGenerateImage.mockResolvedValue({
      data: [{ url: "https://example.com/dalle.png" }],
    });

    const result = await executeGenerateImage({ prompt: "风景" });

    const payload = JSON.parse(result.content[0].text);
    expect(payload.images).toContain("https://example.com/dalle.png");
  });

  it("落盘成功后返回本地路径而非远程 URL", async () => {
    mockQuery.mockReturnValue({ imageModelId: "doubao-seedream-4-0" });
    mockGenerateImage.mockResolvedValue({
      choices: [
        {
          message: {
            content: [{ type: "image_url", image_url: { url: "https://example.com/ok.png" } }],
          },
        },
      ],
    });
    mockPersistGeneratedImage.mockResolvedValue({
      ok: true,
      path: "C:\\temp\\yuna-generated-images\\mcp-image-1.png",
      mimeType: "image/png",
      bytes: 10,
    });

    const result = await executeGenerateImage({ prompt: "一只猫" });
    const payload = JSON.parse(result.content[0].text);
    expect(payload.images).toEqual(["C:\\temp\\yuna-generated-images\\mcp-image-1.png"]);
    expect(payload.message).toContain("已落盘");
  });

  it("响应为字符串 content 时直接收集", async () => {
    mockQuery.mockReturnValue({ imageModelId: "model-1" });
    mockGenerateImage.mockResolvedValue({
      choices: [{ message: { content: "https://example.com/str.png" } }],
    });

    const result = await executeGenerateImage({ prompt: "风景" });

    const payload = JSON.parse(result.content[0].text);
    expect(payload.images).toContain("https://example.com/str.png");
  });
});

// info ============ 服务器创建测试 ============

describe("YunaBuiltinTools: createYunaBuiltinToolsServer", () => {
  it("创建 MCP Server 实例成功", async () => {
    const server = await createYunaBuiltinToolsServer();

    // info McpServer 实例应包含 server 内部对象和 tool 注册方法
    expect(server).toBeDefined();
    expect(server.server).toBeDefined();
    expect(typeof server.registerTool).toBe("function");
  });
});
