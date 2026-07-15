// info 滴滴出行 MCP Server (同步自 Cherry Studio)
// info 提供地图搜索、价格预估、订单管理、司机跟踪等出行服务
// info 仅中国大陆可用，需要 DIDI_API_KEY 环境变量

import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { aiLogger } from '../../../../logger';

const logger = aiLogger;

const BASE_URL = 'http://mcp.didichuxing.com/mcp-servers';

// info 创建 DiDi MCP Server 实例
export async function createDiDiMcpServer(envs?: Record<string, unknown>): Promise<McpServer> {
  const apiKey = (envs?.DIDI_API_KEY as string) || '';

  if (!apiKey) {
    throw new Error('DIDI_API_KEY is required for DiDi MCP server');
  }

  const server = new McpServer({
    name: 'didi-mcp-server',
    version: '0.1.0',
  });

  async function makeRequest(method: string, params: Record<string, unknown>): Promise<unknown> {
    const requestData = {
      jsonrpc: '2.0',
      method,
      id: Date.now(),
      ...(Object.keys(params).length > 0 && { params }),
    };

    const url = `${BASE_URL}?key=${apiKey}`;
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestData),
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${await response.text()}`);
    }

    const data = (await response.json()) as { error?: unknown; result?: unknown };
    if (data.error) {
      throw new Error(`API 错误: ${JSON.stringify(data.error)}`);
    }
    return data.result;
  }

  server.tool(
    'maps_textsearch',
    {
      city: z.string().describe('查询城市'),
      keywords: z.string().describe('搜索关键词'),
      location: z.string().optional().describe('位置坐标，格式: 经度,纬度'),
    },
    async ({ city, keywords, location }) => {
      if (!apiKey) {
        return { content: [{ type: 'text' as const, text: 'DIDI_API_KEY 未配置' }], isError: true };
      }
      try {
        const result = await makeRequest('maps_textsearch', { keywords, city, ...(location && { location }) });
        return { content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }] };
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        logger.error(`[DiDiMcp] maps_textsearch 错误: ${msg}`);
        return { content: [{ type: 'text' as const, text: `地图搜索失败: ${msg}` }], isError: true };
      }
    },
  );

  server.tool(
    'taxi_estimate',
    {
      from_lng: z.string().describe('出发地经度（必须来自地图工具）'),
      from_lat: z.string().describe('出发地纬度（必须来自地图工具）'),
      from_name: z.string().describe('出发地名称'),
      to_lng: z.string().describe('目的地经度（必须来自地图工具）'),
      to_lat: z.string().describe('目的地纬度（必须来自地图工具）'),
      to_name: z.string().describe('目的地名称'),
    },
    async ({ from_lng, from_lat, from_name, to_lng, to_lat, to_name }) => {
      if (!apiKey) {
        return { content: [{ type: 'text' as const, text: 'DIDI_API_KEY 未配置' }], isError: true };
      }
      try {
        const result = await makeRequest('taxi_estimate', { from_lng, from_lat, from_name, to_lng, to_lat, to_name });
        return { content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }] };
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        logger.error(`[DiDiMcp] taxi_estimate 错误: ${msg}`);
        return { content: [{ type: 'text' as const, text: `价格预估失败: ${msg}` }], isError: true };
      }
    },
  );

  server.tool(
    'taxi_create_order',
    {
      product_category: z.string().describe('车辆类别 ID（来自预估结果，多个用逗号分隔）'),
      estimate_trace_id: z.string().describe('预估追踪 ID（来自预估结果）'),
      caller_car_phone: z.string().optional().describe('叫车人电话（可选）'),
    },
    async ({ product_category, estimate_trace_id, caller_car_phone }) => {
      if (!apiKey) {
        return { content: [{ type: 'text' as const, text: 'DIDI_API_KEY 未配置' }], isError: true };
      }
      try {
        const result = await makeRequest('taxi_create_order', {
          product_category,
          estimate_trace_id,
          ...(caller_car_phone && { caller_car_phone }),
        });
        return { content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }] };
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        logger.error(`[DiDiMcp] taxi_create_order 错误: ${msg}`);
        return { content: [{ type: 'text' as const, text: `创建订单失败: ${msg}` }], isError: true };
      }
    },
  );

  server.tool(
    'taxi_cancel_order',
    {
      order_id: z.string().describe('订单 ID（来自创建订单或查询结果）'),
      reason: z.string().optional().describe('取消原因（可选）'),
    },
    async ({ order_id, reason }) => {
      if (!apiKey) {
        return { content: [{ type: 'text' as const, text: 'DIDI_API_KEY 未配置' }], isError: true };
      }
      try {
        const result = await makeRequest('taxi_cancel_order', { order_id, ...(reason && { reason }) });
        return { content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }] };
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        logger.error(`[DiDiMcp] taxi_cancel_order 错误: ${msg}`);
        return { content: [{ type: 'text' as const, text: `取消订单失败: ${msg}` }], isError: true };
      }
    },
  );

  server.tool(
    'taxi_generate_ride_app_link',
    {
      from_lng: z.string().describe('出发地经度'),
      from_lat: z.string().describe('出发地纬度'),
      to_lng: z.string().describe('目的地经度'),
      to_lat: z.string().describe('目的地纬度'),
      product_category: z.string().optional().describe('车辆类别 ID（可选）'),
    },
    async ({ from_lng, from_lat, to_lng, to_lat, product_category }) => {
      if (!apiKey) {
        return { content: [{ type: 'text' as const, text: 'DIDI_API_KEY 未配置' }], isError: true };
      }
      try {
        const result = await makeRequest('taxi_generate_ride_app_link', {
          from_lng, from_lat, to_lng, to_lat,
          ...(product_category && { product_category }),
        });
        return { content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }] };
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        logger.error(`[DiDiMcp] taxi_generate_ride_app_link 错误: ${msg}`);
        return { content: [{ type: 'text' as const, text: `生成跳转链接失败: ${msg}` }], isError: true };
      }
    },
  );

  server.tool(
    'taxi_get_driver_location',
    {
      order_id: z.string().describe('出租车订单 ID'),
    },
    async ({ order_id }) => {
      if (!apiKey) {
        return { content: [{ type: 'text' as const, text: 'DIDI_API_KEY 未配置' }], isError: true };
      }
      try {
        const result = await makeRequest('taxi_get_driver_location', { order_id });
        return { content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }] };
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        logger.error(`[DiDiMcp] taxi_get_driver_location 错误: ${msg}`);
        return { content: [{ type: 'text' as const, text: `获取司机位置失败: ${msg}` }], isError: true };
      }
    },
  );

  server.tool(
    'taxi_query_order',
    {
      order_id: z.string().optional().describe('订单 ID（可选，不传则查询未完成订单）'),
    },
    async ({ order_id }) => {
      if (!apiKey) {
        return { content: [{ type: 'text' as const, text: 'DIDI_API_KEY 未配置' }], isError: true };
      }
      try {
        const result = await makeRequest('taxi_query_order', { ...(order_id && { order_id }) });
        return { content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }] };
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        logger.error(`[DiDiMcp] taxi_query_order 错误: ${msg}`);
        return { content: [{ type: 'text' as const, text: `查询订单失败: ${msg}` }], isError: true };
      }
    },
  );

  return server;
}
