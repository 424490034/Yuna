/**
 * @jest-environment node
 */
// info web_scrape 独立模块单元测试
// info 覆盖工具注册辅助函数与日志前缀,严禁真实网络

// info mock logger 避免 Electron 依赖链加载失败
jest.mock("../../../../../logger", () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock 精选站点抓取器批量入口(严禁真实网络)
const mockScrapeUrls = jest.fn();
jest.mock("../../../../../ai/tools/websearch/scrapers/registry", () => ({
  scrapeUrls: mockScrapeUrls,
}));

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { aiLogger } from "../../../../../logger";
import {
  WEB_SCRAPE_TOOL_NAME,
  executeWebScrape,
  registerWebScrapeTool,
} from "../webScrapeTool";

// info 注册调用记录的假服务器
interface FakeRegisterCall {
  name: string;
  config: { description: string; inputSchema: Record<string, unknown> };
  handler: (args: unknown) => Promise<{
    content: Array<{ type: "text"; text: string }>;
  }>;
}

// info 采集 registerTool 入参
function createFakeServer(calls: FakeRegisterCall[]): McpServer {
  return {
    registerTool: jest.fn(
      (
        name: string,
        config: FakeRegisterCall["config"],
        handler: FakeRegisterCall["handler"],
      ) => {
        calls.push({ name, config, handler });
      },
    ),
  } as unknown as McpServer;
}

// info 每个测试后清理 mock
afterEach(() => {
  jest.clearAllMocks();
});

describe("WebScrapeTool: 注册辅助", () => {
  it("注册工具名为 web_scrape 且包含 urls/maxLength 入参", () => {
    const calls: FakeRegisterCall[] = [];
    registerWebScrapeTool(createFakeServer(calls));

    expect(calls).toHaveLength(1);
    expect(calls[0].name).toBe(WEB_SCRAPE_TOOL_NAME);
    expect(calls[0].name).toBe("web_scrape");
    expect(calls[0].config.description).toContain("GitHub");
    expect(Object.keys(calls[0].config.inputSchema).sort()).toEqual([
      "maxLength",
      "urls",
    ]);
  });

  it("注册的处理器透传参数并返回结果 JSON", async () => {
    const calls: FakeRegisterCall[] = [];
    registerWebScrapeTool(createFakeServer(calls));
    mockScrapeUrls.mockResolvedValue({
      results: [
        {
          title: "MDN",
          url: "https://developer.mozilla.org/",
          content: "正文",
          fetchedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
      failures: [],
    });

    const result = await calls[0].handler({
      urls: ["https://developer.mozilla.org/"],
    });

    expect(mockScrapeUrls).toHaveBeenCalledWith([
      "https://developer.mozilla.org/",
    ]);
    const payload = JSON.parse(result.content[0].text);
    expect(payload.results[0].title).toBe("MDN");
    expect(payload.failures).toHaveLength(0);
  });
});

describe("WebScrapeTool: 日志前缀", () => {
  it("成功与失败日志使用中性前缀", async () => {
    mockScrapeUrls.mockResolvedValue({ results: [], failures: [] });
    await executeWebScrape({ urls: ["https://example.com"] });

    mockScrapeUrls.mockRejectedValue(new Error("失败"));
    await executeWebScrape({ urls: ["https://example.com"] });

    expect(aiLogger.info).toHaveBeenCalledWith(
      expect.stringContaining("[yunaBuiltinTools:web_scrape]"),
    );
    expect(aiLogger.error).toHaveBeenCalledWith(
      expect.stringContaining("[yunaBuiltinTools:web_scrape]"),
    );
  });
});
