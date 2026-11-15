/**
 * @jest-environment node
 */
import { EventEmitter } from 'node:events';
import type { Request, Response } from 'express';
import type { MdxpHandlerDeps } from '../mdxpHandlers';
import { attachMdxpEvents } from '../mdxpSse';
import { ARIA2_ID, MEDIA_ID, makeDetail } from './helpers/mdxpHarness';

/** 构造响应桩 */
const createResponse = () => {
  const res = {
    writableEnded: false,
    status: jest.fn(),
    setHeader: jest.fn(),
    flushHeaders: jest.fn(),
    write: jest.fn(),
    end: jest.fn(),
    on: jest.fn(),
  };
  res.end.mockImplementation(() => {
    res.writableEnded = true;
  });
  return res;
};

describe('desktop MDXP event stream', () => {
  it('writes the first frame, progress, completion, error and stats', async () => {
    const details = [
      makeDetail({ id: ARIA2_ID, status: 'downloading' }),
      makeDetail({
        id: MEDIA_ID,
        status: 'completed',
        finalPath: 'C:/downloads/movie.mp4',
        speedBps: 0,
      }),
      makeDetail({
        id: 'bbb2',
        status: 'failed',
        error: '网络错误',
        errorCode: 'MEDIA_NETWORK',
      }),
    ];
    const deps = {
      submission: { submit: jest.fn() },
      tasks: {
        list: jest.fn(),
        details: jest.fn(async () => details),
        pause: jest.fn(),
        resume: jest.fn(),
        remove: jest.fn(),
      },
    } as unknown as MdxpHandlerDeps;
    const req = new EventEmitter() as unknown as Request;
    const res = createResponse();
    const clearSpy = jest.spyOn(global, 'clearInterval');

    await attachMdxpEvents({
      deps,
      req,
      res: res as unknown as Response,
    });

    const frames = res.write.mock.calls.map((call) => call[0]).join('');
    expect(res.write.mock.calls[0][0]).toBe(': connected\n\n');
    expect(frames).toContain('event: $/task/progress');
    expect(frames).toContain('event: $/task/completed');
    expect(frames).toContain('event: $/task/error');
    expect(frames).toContain('event: $/stats');
    expect(frames).toContain('"taskId":"6f1c2d3e-4a5b-6c7d-8e9f-0a1b2c3d4e5f"');
    expect(frames).toContain('"code":"MEDIA_NETWORK"');
    expect(clearSpy).not.toHaveBeenCalled();

    req.emit('close');
    expect(clearSpy).toHaveBeenCalledTimes(2);
    expect(res.end).toHaveBeenCalledTimes(1);

    req.emit('close');
    expect(res.end).toHaveBeenCalledTimes(1);
    clearSpy.mockRestore();
  });

  it('emits a stream error frame when task reading fails', async () => {
    const deps = {
      submission: { submit: jest.fn() },
      tasks: {
        list: jest.fn(),
        details: jest.fn(async () => {
          throw new Error('读取失败');
        }),
        pause: jest.fn(),
        resume: jest.fn(),
        remove: jest.fn(),
      },
    } as unknown as MdxpHandlerDeps;
    const req = new EventEmitter() as unknown as Request;
    const res = createResponse();

    await attachMdxpEvents({
      deps,
      req,
      res: res as unknown as Response,
    });

    const frames = res.write.mock.calls.map((call) => call[0]).join('');
    expect(frames).toContain('"code":"STREAM_ERROR"');
    expect(frames).toContain('"message":"读取失败"');
    req.emit('close');
  });
});
