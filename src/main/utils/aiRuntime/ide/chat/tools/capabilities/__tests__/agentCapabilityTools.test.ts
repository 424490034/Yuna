import { buildAgentCapabilityTools } from '../agentCapabilityTools';

describe('buildAgentCapabilityTools', () => {
  it('按计划只注册启用工具', () => {
    const tools = buildAgentCapabilityTools({
      plan: {
        enabled: true,
        transcribe: true,
        speak: false,
        ocr: true,
        semanticSearch: false,
      },
      descriptions: {
        transcribe: 'transcribe',
        speak: 'speak',
        ocr: 'ocr',
        semanticSearch: 'semanticSearch',
      },
      deps: {
        voice: {
          resolvePath: (value) => value,
          transcribe: async () => ({ text: '', engine: 'local' }),
          synthesize: async () => ({ ok: false, reason: 'unused' }),
          play: async () => undefined,
          outDir: 'C:/tmp',
        },
        ocr: {
          resolvePath: (value) => value,
          extname: () => '.png',
          statFile: async () => ({ isFile: true }),
          modelPaths: () => ({
            detection: 'd',
            recognition: 'r',
            charactersDictionary: 'c',
          }),
          recognize: async () => '',
          processPdf: async () => ({ text: '' }),
          probePdf: async () => ({ ok: true, pages: 1 }),
          renderPdfPage: async () => ({ ok: true, png: Buffer.from('x') }),
          maxPdfPageBytes: 1024,
        },
        semantic: {
          workspaceRoot: undefined,
          search: async () => ({
            query: '',
            results: [],
            truncated: { files: false, chunks: false },
          }),
        },
      },
    });
    expect(Object.keys(tools).sort()).toEqual(['ocr', 'transcribe']);
  });
});
