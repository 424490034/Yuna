import { tool } from 'ai';
import { openclawBrowserTool, browserToolSchema } from './browser/tool';
import { openclawCanvasTool, canvasSchema } from './canvas/tool';
import { openclawImageTool, imageSchema } from './image/tool';
import { openclawTtsTool, ttsSchema } from './tts/tool';
import { webFetchTool, webFetchSchema } from './webFetch/tool';
import { webSearchTool, webSearchSchema } from './web/webSearchTool';
import { openclawEditTool, editSchema } from './edit/tool';
import { openclawGlobTool, globSchema } from './glob/tool';
import { openclawGrepTool, grepSchema } from './grep/tool';
import { openclawApplyPatchTool, applyPatchSchema } from './applyPatch/tool';
import { wrapExternalContent } from './utils/externalContent';
import {
  imageResultFromFile,
  jsonResult,
  parseFileRef,
  type OpenClawToolResult,
} from './utils/toolResult';
import * as z from 'zod';

type ExecutableTool = {
  execute: (args: unknown) => Promise<unknown>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isOpenClawToolResult(value: unknown): value is OpenClawToolResult {
  if (!isRecord(value)) return false;
  const content = value.content;
  if (!Array.isArray(content)) return false;
  return 'details' in value;
}

async function toBrowserCompatResult(
  args: unknown,
  result: unknown,
): Promise<OpenClawToolResult> {
  if (isOpenClawToolResult(result)) {
    return result;
  }

  const action =
    isRecord(args) && typeof args.action === 'string' ? args.action : '';
  const kind =
    action === 'snapshot' || action === 'console' || action === 'tabs'
      ? action
      : undefined;

  if (
    action === 'screenshot' &&
    isRecord(result) &&
    typeof result.file === 'string'
  ) {
    const parsed = parseFileRef(result.file);
    if (parsed && parsed.kind === 'MEDIA') {
      return await imageResultFromFile({
        fileRefText: result.file,
        absolutePath: parsed.absolutePath,
        details: result,
      });
    }
    return jsonResult(result);
  }

  if (action === 'pdf') {
    if (isRecord(result) && typeof result.file === 'string') {
      return {
        content: [{ type: 'text', text: result.file }],
        details: result,
      };
    }
    return jsonResult(result);
  }

  if (action === 'snapshot' && isRecord(result)) {
    const snapshotFormat =
      typeof result.snapshotFormat === 'string' ? result.snapshotFormat : '';

    if (snapshotFormat === 'ai') {
      const extractedText = typeof result.text === 'string' ? result.text : '';
      const wrappedSnapshot = wrapExternalContent(extractedText, {
        source: 'browser',
        includeWarning: true,
      });
      const safeDetails: Record<string, unknown> = {
        ok: true,
        format: 'ai',
        targetId:
          typeof result.targetId === 'string' ? result.targetId : undefined,
        url: typeof result.url === 'string' ? result.url : undefined,
        truncated:
          typeof result.truncated === 'boolean' ? result.truncated : undefined,
        externalContent: {
          untrusted: true,
          source: 'browser',
          kind: 'snapshot',
          format: 'ai',
          wrapped: true,
        },
      };
      return {
        content: [{ type: 'text', text: wrappedSnapshot }],
        details: safeDetails,
      };
    }

    const wrappedText = wrapExternalContent(JSON.stringify(result, null, 2), {
      source: 'browser',
      includeWarning: true,
    });
    const safeDetails: Record<string, unknown> = {
      ok: true,
      externalContent: {
        untrusted: true,
        source: 'browser',
        kind: 'snapshot',
        format: 'aria',
        wrapped: true,
      },
    };
    return {
      content: [{ type: 'text', text: wrappedText }],
      details: safeDetails,
    };
  }

  if (kind && isRecord(result)) {
    const wrappedText = wrapExternalContent(JSON.stringify(result, null, 2), {
      source: 'browser',
      includeWarning: true,
    });
    const safeDetails: Record<string, unknown> = {
      ok: true,
      externalContent: {
        untrusted: true,
        source: 'browser',
        kind,
        wrapped: true,
      },
    };
    return {
      content: [{ type: 'text', text: wrappedText }],
      details: safeDetails,
    };
  }

  return jsonResult(result);
}

async function toCanvasCompatResult(
  args: unknown,
  result: unknown,
): Promise<OpenClawToolResult> {
  if (isOpenClawToolResult(result)) {
    return result;
  }
  const action =
    isRecord(args) && typeof args.action === 'string' ? args.action : '';
  if (
    action === 'snapshot' &&
    isRecord(result) &&
    typeof result.file === 'string'
  ) {
    const parsed = parseFileRef(result.file);
    if (parsed && parsed.kind === 'MEDIA') {
      return await imageResultFromFile({
        fileRefText: result.file,
        absolutePath: parsed.absolutePath,
        details: result,
      });
    }
  }
  return jsonResult(result);
}

function toImageCompatResult(result: unknown): OpenClawToolResult {
  if (isOpenClawToolResult(result)) {
    return result;
  }
  if (
    isRecord(result) &&
    typeof result.text === 'string' &&
    result.text.trim()
  ) {
    return { content: [{ type: 'text', text: result.text }], details: result };
  }
  return jsonResult(result);
}

export const browserTool = tool({
  description: 'OpenClaw compat browser tool (content/details output).',
  inputSchema: browserToolSchema,
  execute: async (args: z.infer<typeof browserToolSchema>) =>
    await toBrowserCompatResult(
      args,
      await (openclawBrowserTool as unknown as ExecutableTool).execute(args),
    ),
});

export const canvasTool = tool({
  description: 'OpenClaw compat canvas tool (content/details output).',
  inputSchema: canvasSchema,
  execute: async (args: z.infer<typeof canvasSchema>) =>
    await toCanvasCompatResult(
      args,
      await (openclawCanvasTool as unknown as ExecutableTool).execute(args),
    ),
});

export const imageTool = tool({
  description: 'OpenClaw compat image tool (content/details output).',
  inputSchema: imageSchema,
  execute: async (args: z.infer<typeof imageSchema>) =>
    toImageCompatResult(
      await (openclawImageTool as unknown as ExecutableTool).execute(args),
    ),
});

export const ttsTool = tool({
  description: 'OpenClaw compat tts tool (content/details output).',
  inputSchema: ttsSchema,
  execute: async (args: z.infer<typeof ttsSchema>) => {
    const result = await (openclawTtsTool as unknown as ExecutableTool).execute(
      args,
    );
    if (isOpenClawToolResult(result)) {
      return result;
    }
    if (
      isRecord(result) &&
      typeof result.text === 'string' &&
      result.text.trim()
    ) {
      return {
        content: [{ type: 'text', text: result.text }],
        details: result,
      };
    }
    return jsonResult(result);
  },
});

export const webFetchCompatTool = tool({
  description: 'OpenClaw compat web_fetch tool (content/details output).',
  inputSchema: webFetchSchema,
  execute: async (args: z.infer<typeof webFetchSchema>) =>
    jsonResult(await (webFetchTool as unknown as ExecutableTool).execute(args)),
});

export const webSearchCompatTool = tool({
  description: 'OpenClaw compat web_search tool (content/details output).',
  inputSchema: webSearchSchema,
  execute: async (args: z.infer<typeof webSearchSchema>) =>
    jsonResult(
      await (webSearchTool as unknown as ExecutableTool).execute(args),
    ),
});

export const editCompatTool = tool({
  description: 'OpenClaw compat edit tool (content/details output).',
  inputSchema: editSchema,
  execute: async (args: z.infer<typeof editSchema>) =>
    jsonResult(
      await (openclawEditTool as unknown as ExecutableTool).execute(args),
    ),
});

export const globCompatTool = tool({
  description: 'OpenClaw compat glob tool (content/details output).',
  inputSchema: globSchema,
  execute: async (args: z.infer<typeof globSchema>) =>
    jsonResult(
      await (openclawGlobTool as unknown as ExecutableTool).execute(args),
    ),
});

export const grepCompatTool = tool({
  description: 'OpenClaw compat grep tool (content/details output).',
  inputSchema: grepSchema,
  execute: async (args: z.infer<typeof grepSchema>) =>
    jsonResult(
      await (openclawGrepTool as unknown as ExecutableTool).execute(args),
    ),
});

export const applyPatchCompatTool = tool({
  description:
    'Apply one complete unified diff or apply_patch payload to a file. Use this when the user asks to apply an existing patch as a whole instead of editing lines manually.',
  inputSchema: applyPatchSchema,
  execute: async (args: z.infer<typeof applyPatchSchema>) =>
    jsonResult(
      await (openclawApplyPatchTool as unknown as ExecutableTool).execute(args),
    ),
});
