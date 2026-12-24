/**
 * 对外视觉理解 SKILL.md 生成与打包分发路径解析（纯函数可单测）。
 */
import path from 'node:path';
import { VISION_MCP_SERVER_NAME, VISION_MCP_TOOL_SPECS } from './visionMcp';

// 定位随应用分发的 stdio 桥脚本路径（开发态与打包态）
export function resolveStdioBridgePath(appPath: string, packaged: boolean, resourcesPath?: string): string {
  const rel = path.join('local-llm', 'vision-mcp-stdio.cjs');
  return packaged && resourcesPath
    ? path.join(resourcesPath, 'resources', rel)
    : path.join(appPath, 'resources', rel);
}

// 生成标准 SKILL.md 文本（front matter + 教外部模型如何接入调用本地视觉能力的说明）
export function buildVisionSkillMarkdown(
  httpUrl: string | null,
  stdioScriptPath: string,
  nodeCommand = 'node',
): string {
  const url = httpUrl || 'http://127.0.0.1:19321/mcp';
  const toolLines = VISION_MCP_TOOL_SPECS.map((t) => {
    const props = Object.keys((t.inputSchema as { properties?: object }).properties ?? {});
    return `- \`${t.name}\`：${t.description}\n  - 参数：${props.length ? props.join(', ') : '无参数'}`;
  }).join('\n');
  const mcpConfig = JSON.stringify(
    {
      mcpServers: {
        [VISION_MCP_SERVER_NAME]: {
          command: nodeCommand,
          args: [stdioScriptPath],
          env: {
            VISION_MCP_URL: url,
            ...(nodeCommand !== 'node' ? { ELECTRON_RUN_AS_NODE: '1' } : {}),
          },
        },
      },
    },
    null,
    2,
  );
  const httpConfig = JSON.stringify(
    {
      mcpServers: {
        [VISION_MCP_SERVER_NAME]: { type: 'http', url },
      },
    },
    null,
    2,
  );
  return [
    '---',
    `name: ${VISION_MCP_SERVER_NAME}`,
    'description: 调用本地部署的视觉模型分析本地图片、识别视频内容（自动抽帧）与部署视觉模型的本地能力包，通过 MCP 接入。',
    '---',
    '',
    '# 本地视觉理解（图片 / 视频理解）',
    '',
    '本技能用于调用本机部署的多模态视觉模型（需主模型 GGUF 配套 mmproj 视觉投影）分析图片和视频文件。',
    '',
    '## 接入方式（二选一）',
    '',
    '方式 A：直接连接本机已启动的 Streamable HTTP MCP 服务（推荐，跨客户端共享同一个已加载模型）：',
    '```json',
    httpConfig,
    '```',
    '',
    `方式 B：通过 stdio 桥脚本接入（Claude Desktop / Cursor 等客户端直接拉起）：`,
    '```json',
    mcpConfig,
    '```',
    '',
    '> 前置条件：本地「视觉理解」页已开启「对外 MCP 服务」（若未开启，请先在应用里启动服务或在本机运行模型）。',
    '',
    '## 可用 MCP 工具',
    toolLines,
    '',
    '## 使用建议',
    '- 调用图片分析前确认目标机器上存在该图片路径；若传 `imageBase64` 建议小于 8MB 原图。',
    '- 调用视频分析时给文件绝对路径，工具会自动用 ffmpeg 均匀抽帧并带时间标签送给视觉模型。',
    '- 若模型未加载，可先调用 `vision_deploy_model` 或直接调用分析工具（服务端会自动加载已安装视觉模型）。',
  ].join('\n');
}
