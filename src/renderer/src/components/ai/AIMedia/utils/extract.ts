type UnknownRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is UnknownRecord =>
  typeof value === 'object' && value !== null;

const asString = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;

const isString = (value: unknown): value is string => typeof value === 'string';

const getRecord = (value: unknown): UnknownRecord | undefined =>
  isRecord(value) ? value : undefined;

const normalizeUrlString = (raw: string): string => {
  let s = raw.trim();
  if (!s) return '';

  s = s.replace(/^`+/, '').replace(/`+$/, '').trim();

  const wrappers: Array<'"' | "'"> = ['"', "'"];
  for (const w of wrappers) {
    if (s.startsWith(w) && s.endsWith(w) && s.length > 1) {
      s = s.slice(1, -1).trim();
    }
  }

  return s;
};

const asUrlString = (value: unknown): string | undefined => {
  const s = asString(value);
  if (!s) return undefined;
  const normalized = normalizeUrlString(s);
  return normalized ? normalized : undefined;
};

export const extractTaskId = (data: unknown): string | undefined => {
  if (!isRecord(data)) return undefined;
  const dataRecord = getRecord(data.data);
  const resultRecord = getRecord(data.result);
  const taskRecord = getRecord(data.task);
  const dataString = asString(data.data);
  const resultString = asString(data.result);
  const taskString = asString(data.task);

  return (
    asString(data.taskId) ||
    asString(data.task_id) ||
    asString(data.id) ||
    dataString ||
    resultString ||
    taskString ||
    asString(dataRecord?.taskId) ||
    asString(dataRecord?.task_id) ||
    asString(dataRecord?.id) ||
    asString(resultRecord?.taskId) ||
    asString(resultRecord?.task_id) ||
    asString(resultRecord?.id) ||
    asString(taskRecord?.taskId) ||
    asString(taskRecord?.task_id) ||
    asString(taskRecord?.id)
  );
};

export const extractStatusText = (data: unknown): string | undefined => {
  if (!isRecord(data)) return undefined;
  const dataRecord = getRecord(data.data);
  const resultRecord = getRecord(data.result);
  const taskRecord = getRecord(data.task);
  const innerTaskRecord = getRecord(dataRecord?.task);

  return (
    asString(data.status) ||
    asString(data.state) ||
    asString(data.task_status) ||
    asString(dataRecord?.task_status) ||
    asString(dataRecord?.status) ||
    asString(dataRecord?.state) ||
    asString(resultRecord?.task_status) ||
    asString(resultRecord?.status) ||
    asString(resultRecord?.state) ||
    asString(taskRecord?.task_status) ||
    asString(taskRecord?.status) ||
    asString(taskRecord?.state) ||
    asString(innerTaskRecord?.status) ||
    asString(innerTaskRecord?.state)
  );
};

export type ExtractedAssets = {
  images: string[];
  videoUrl?: string;
  audioUrls?: string[];
};

const isVideoUrl = (url: string) => {
  const normalized = url.toLowerCase();
  const pathname = normalized.split(/[?#]/)[0];
  if (pathname.endsWith('.mp4')) return true;
  if (pathname.endsWith('.webm')) return true;
  if (pathname.endsWith('.mov')) return true;
  if (pathname.endsWith('.m3u8')) return true;
  if (normalized.includes('video')) return true;
  if (normalized.includes('kling') && normalized.includes('download'))
    return true;
  return false;
};

const isAudioUrl = (url: string) => {
  const normalized = url.toLowerCase();
  const pathname = normalized.split(/[?#]/)[0];
  if (
    pathname.endsWith('.mp3') ||
    pathname.endsWith('.wav') ||
    pathname.endsWith('.m4a') ||
    pathname.endsWith('.aac') ||
    pathname.endsWith('.flac') ||
    pathname.endsWith('.ogg')
  ) {
    return true;
  }
  if (normalized.includes('audio')) return true;
  return false;
};

const pickUrl = (record: UnknownRecord | undefined): string | undefined => {
  if (!record) return undefined;
  return (
    asUrlString(record.url) ||
    asUrlString(record.videoUrl) ||
    asUrlString(record.video_url) ||
    asUrlString(record.imageUrl) ||
    asUrlString(record.image_url)
  );
};

const pickAudioUrl = (
  record: UnknownRecord | undefined,
): string | undefined => {
  if (!record) return undefined;
  return (
    asUrlString(record.audioUrl) ||
    asUrlString(record.audio_url) ||
    asUrlString(record.audio) ||
    asUrlString(record.mp3Url) ||
    asUrlString(record.mp3_url)
  );
};

export const extractAssets = (data: unknown): ExtractedAssets => {
  if (!isRecord(data)) return { images: [] };

  const images: string[] = [];
  const audioUrls: string[] = [];
  const asArray = (value: unknown): unknown[] | undefined =>
    Array.isArray(value) ? value : undefined;

  const topUrl = pickUrl(data);
  if (topUrl) {
    if (isVideoUrl(topUrl)) return { images: [], videoUrl: topUrl };
    if (isAudioUrl(topUrl)) {
      audioUrls.push(topUrl);
    } else {
      images.push(topUrl);
    }
  }
  const topAudio = pickAudioUrl(data);
  if (topAudio) audioUrls.push(topAudio);

  const assets = isRecord(data.assets) ? data.assets : undefined;
  const assetsUrl = pickUrl(assets);
  const assetsVideo = assets ? asString(assets.video) : undefined;
  const assetsAudio =
    pickAudioUrl(assets) || (assets ? asString(assets.audio) : undefined);
  const assetsCandidate = assetsUrl || assetsVideo;
  if (assetsCandidate) {
    if (isVideoUrl(assetsCandidate))
      return { images: [], videoUrl: assetsCandidate };
    if (isAudioUrl(assetsCandidate)) {
      audioUrls.push(assetsCandidate);
    } else {
      images.push(assetsCandidate);
    }
  }
  if (assetsAudio) audioUrls.push(assetsAudio);

  const dataRecord = getRecord(data.data);
  const dataUrl = pickUrl(dataRecord);
  if (dataUrl) {
    if (isVideoUrl(dataUrl)) return { images: [], videoUrl: dataUrl };
    if (isAudioUrl(dataUrl)) {
      audioUrls.push(dataUrl);
    } else {
      images.push(dataUrl);
    }
  }
  const dataAudio = pickAudioUrl(dataRecord);
  if (dataAudio) audioUrls.push(dataAudio);

  const dataAssets = getRecord(dataRecord?.assets);
  const dataAssetsUrl = pickUrl(dataAssets);
  const dataAssetsVideo = dataAssets ? asString(dataAssets.video) : undefined;
  const dataAssetsAudio =
    pickAudioUrl(dataAssets) ||
    (dataAssets ? asString(dataAssets.audio) : undefined);
  const dataAssetsCandidate = dataAssetsUrl || dataAssetsVideo;
  if (dataAssetsCandidate) {
    if (isVideoUrl(dataAssetsCandidate))
      return { images: [], videoUrl: dataAssetsCandidate };
    if (isAudioUrl(dataAssetsCandidate)) {
      audioUrls.push(dataAssetsCandidate);
    } else {
      images.push(dataAssetsCandidate);
    }
  }
  if (dataAssetsAudio) audioUrls.push(dataAssetsAudio);

  // Flux result: { result: { sample: "url" } }
  const resultRecord = getRecord(data.result);
  const resultSample = resultRecord ? asString(resultRecord.sample) : undefined;
  if (resultSample) {
    if (isVideoUrl(resultSample)) return { images: [], videoUrl: resultSample };
    if (isAudioUrl(resultSample)) {
      audioUrls.push(resultSample);
    } else {
      images.push(resultSample);
    }
  }

  // Common result.output.url pattern
  const outputRecord = getRecord(data.output);
  const outputUrl = pickUrl(outputRecord);
  if (outputUrl) {
    if (isVideoUrl(outputUrl)) return { images: [], videoUrl: outputUrl };
    if (isAudioUrl(outputUrl)) {
      audioUrls.push(outputUrl);
    } else {
      images.push(outputUrl);
    }
  }

  const dataRecord2 = getRecord(data.data);
  const dataRecord2Inner = getRecord(dataRecord2?.data);
  const maybeArray =
    asArray(data.data) ||
    asArray(data.clips) ||
    asArray(dataRecord2?.data) ||
    asArray(dataRecord2?.clips) ||
    asArray(dataRecord2Inner?.data) ||
    asArray(dataRecord2Inner?.clips);
  if (maybeArray) {
    const urls = maybeArray
      .flatMap((item) => {
        if (!isRecord(item)) return [];
        const candidates = [pickAudioUrl(item), pickUrl(item)];
        return candidates
          .filter((u): u is string => typeof u === 'string' && Boolean(u))
          .filter((u) => isString(u));
      })
      .filter((u) => Boolean(u));
    const videoUrl = urls.find((u) => isVideoUrl(u));
    if (videoUrl) return { images: [], videoUrl };
    const audios = urls.filter((u) => isAudioUrl(u));
    const imgs = urls.filter((u) => !isAudioUrl(u));
    return { images: imgs, audioUrls: audios };
  }

  const pickTaskResultVideos = (
    taskResult: UnknownRecord | undefined,
  ): string | undefined => {
    if (!taskResult) return undefined;
    const maybeVideos = taskResult.videos;
    if (!Array.isArray(maybeVideos)) return undefined;
    for (const item of maybeVideos) {
      if (!isRecord(item)) continue;
      const url = pickUrl(item);
      if (url) return url;
    }
    return undefined;
  };

  const pickTaskResultImages = (
    taskResult: UnknownRecord | undefined,
  ): string[] => {
    if (!taskResult) return [];
    const maybeImages = taskResult.images;
    if (!Array.isArray(maybeImages)) return [];
    return maybeImages
      .map((item) => {
        if (typeof item === 'string') return asUrlString(item);
        if (!isRecord(item)) return undefined;
        return pickUrl(item);
      })
      .filter((u): u is string => Boolean(u));
  };

  const topTaskResult = getRecord(data.task_result);
  const topTaskVideo = pickTaskResultVideos(topTaskResult);
  if (topTaskVideo) return { images: [], videoUrl: topTaskVideo };
  const topTaskImages = pickTaskResultImages(topTaskResult);
  if (topTaskImages.length > 0) images.push(...topTaskImages);

  const dataTaskResult = getRecord(dataRecord?.task_result);
  const dataTaskVideo = pickTaskResultVideos(dataTaskResult);
  if (dataTaskVideo) return { images: [], videoUrl: dataTaskVideo };
  const dataTaskImages = pickTaskResultImages(dataTaskResult);
  if (dataTaskImages.length > 0) images.push(...dataTaskImages);

  const uniqueAudios = Array.from(new Set(audioUrls)).filter((u) => Boolean(u));
  return uniqueAudios.length > 0
    ? { images, audioUrls: uniqueAudios }
    : { images };
};

export const extractFailReason = (value: unknown): string | undefined => {
  const visited = new Set<unknown>();

  const pick = (v: unknown): string | undefined => {
    if (!isRecord(v)) return undefined;
    return (
      asString(v.fail_reason) ||
      asString(v.failReason) ||
      asString(v.reason) ||
      asString(v.message) ||
      asString(v.error)
    );
  };

  const queue: unknown[] = [value];
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || typeof current !== 'object') continue;
    if (visited.has(current)) continue;
    visited.add(current);

    const direct = pick(current);
    if (direct) return direct;

    const record = current as UnknownRecord;
    const next: unknown[] = [
      record.data,
      record.result,
      record.task,
      record.response,
      isRecord(record.response)
        ? (record.response as UnknownRecord).data
        : null,
      record.error,
      record.cause,
    ];
    next.forEach((n) => {
      if (n && typeof n === 'object' && !visited.has(n)) queue.push(n);
    });
  }

  return undefined;
};

export const toErrorMessage = (err: unknown): string => {
  const failReason = extractFailReason(err);
  if (failReason) return failReason;
  if (err instanceof Error) return err.message;
  if (typeof err === 'string') return err;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
};
