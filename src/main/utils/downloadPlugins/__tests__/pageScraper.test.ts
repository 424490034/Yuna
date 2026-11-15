import type {
  BeforeCreatePluginRequest,
  DownloadPluginApi,
} from '../types';
import { pageScraperPlugin } from '../builtin/pageScraper';

/** Build a beforeCreate request */
const createRequest = (url = 'https://example.com/watch/1'): BeforeCreatePluginRequest => ({
  taskType: 'uri',
  uris: [url],
  saveDir: 'C:/downloads',
  headers: { cookie: 'sid=1' },
});

/** Build a plugin API with a mocked HTTP capability */
const createApi = (
  mode: string,
  request: jest.Mock,
): DownloadPluginApi => ({
  pluginId: 'builtin.page-scraper',
  config: { mode, maxLinks: 4 },
  capabilities: {
    log: {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    },
    i18n: {
      t: (key: string) => key,
    },
    http: { request },
  },
});

/** Run the plugin hook */
const runHook = (
  request: BeforeCreatePluginRequest,
  api: DownloadPluginApi,
): ReturnType<NonNullable<typeof pageScraperPlugin.beforeCreate>> =>
  pageScraperPlugin.beforeCreate!(request, api);

describe('page scraper plugin', () => {
  it('extracts media links and resolves relative addresses', async () => {
    const request = jest.fn().mockResolvedValue({
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
      body: `
        <html><head>
          <meta property="og:video" content="/media/trailer.mp4" />
        </head><body>
          <video src="video/main.m3u8"></video>
          <img src="/img/poster.jpg" />
          <a href="../files/archive.zip">archive</a>
        </body></html>
      `,
      truncated: false,
    });

    const result = await runHook(
      createRequest('https://example.com/watch/1'),
      createApi('media', request),
    );

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://example.com/watch/1',
        method: 'GET',
        headers: expect.objectContaining({
          accept: 'text/html,*/*;q=0.8',
          cookie: 'sid=1',
        }),
      }),
    );
    expect(result).toEqual({
      uris: [
        'https://example.com/media/trailer.mp4',
        'https://example.com/watch/video/main.m3u8',
        'https://example.com/img/poster.jpg',
      ],
      outs: [],
    });
  });

  it('returns all http links in all mode without duplicates', async () => {
    const request = jest.fn().mockResolvedValue({
      status: 200,
      headers: {},
      body: `
        <html><body>
          <a href="https://cdn.example.com/a.zip">a</a>
          <a href="https://cdn.example.com/a.zip#fragment">dup</a>
          <a href="javascript:void(0)">skip</a>
          <a href="/local">local</a>
        </body></html>
      `,
      truncated: false,
    });

    const result = await runHook(
      createRequest('https://example.com/page'),
      createApi('all', request),
    );

    expect(result).toEqual({
      uris: [
        'https://cdn.example.com/a.zip',
        'https://example.com/local',
      ],
      outs: [],
    });
  });

  it('ignores non-html responses and direct media urls', async () => {
    const request = jest.fn().mockResolvedValue({
      status: 200,
      headers: { 'content-type': 'application/json' },
      body: '{"url":"https://cdn.example.com/a.mp4"}',
      truncated: false,
    });
    const api = createApi('media', request);

    await expect(
      runHook(createRequest('https://example.com/page'), api),
    ).resolves.toBeUndefined();
    await expect(
      runHook(createRequest('https://example.com/movie.mp4'), api),
    ).resolves.toBeUndefined();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('stays disabled in off mode and tolerates request failures', async () => {
    const request = jest.fn();
    const offApi = createApi('off', request);
    await expect(runHook(createRequest(), offApi)).resolves.toBeUndefined();
    expect(request).not.toHaveBeenCalled();

    request.mockRejectedValue(new Error('network down'));
    const failingApi = createApi('all', request);
    await expect(runHook(createRequest(), failingApi)).resolves.toBeUndefined();
    expect(failingApi.capabilities.log?.warn).toHaveBeenCalled();
  });

  it('does not scrape batched uris', async () => {
    const request = jest.fn();
    const api = createApi('all', request);
    const context = createRequest();
    context.uris = ['https://example.com/a', 'https://example.com/b'];

    await expect(runHook(context, api)).resolves.toBeUndefined();
    expect(request).not.toHaveBeenCalled();
  });
});
