/** 创建并加载一个视频元素。视频始终来自本地 Blob，不会离开浏览器。 */
export async function openVideo(file: File): Promise<HTMLVideoElement> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.src = url;
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('视频加载超时。文件可能过大或编码特殊，试试 MP4（H.264）或缩短片段。'));
    }, 15000);
    const onReady = () => {
      if (video.readyState >= 2 && Number.isFinite(video.duration)) {
        cleanup();
        resolve();
      }
    };
    const onError = () => {
      cleanup();
      reject(new Error('浏览器无法解码这个视频。试试 MP4（H.264）格式，或先用系统工具转一次码。'));
    };
    const cleanup = () => {
      clearTimeout(timer);
      video.removeEventListener('loadeddata', onReady);
      video.removeEventListener('durationchange', onReady);
      video.removeEventListener('error', onError);
    };
    video.addEventListener('loadeddata', onReady);
    video.addEventListener('durationchange', onReady);
    video.addEventListener('error', onError);
    // 某些容器 loadeddata 很早触发，稍后再探一次
    setTimeout(onReady, 1200);
  });

  // 第一帧必须在 0 处解码，否则后面 seek 可能拿到黑帧
  await seekTo(video, 0);
  return video;
}

export function seekTo(video: HTMLVideoElement, time: number): Promise<void> {
  const duration = Number.isFinite(video.duration) ? video.duration : 0;
  const target = Math.max(0, Math.min(time, Math.max(0, duration - 0.03)));
  return new Promise((resolve) => {
    if (Math.abs(video.currentTime - target) < 0.002 && video.readyState >= 2) {
      resolve();
      return;
    }
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener('seeked', done);
      resolve();
    };
    video.addEventListener('seeked', done);
    video.currentTime = target;
    // 兜底：个别浏览器不派发 seeked
    setTimeout(done, 1500);
  });
}

/** 按 cover 方式把当前画面画进目标尺寸的画布 */
export function grabFrame(video: HTMLVideoElement, targetW: number, targetH: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const vw = video.videoWidth || targetW;
  const vh = video.videoHeight || targetH;
  const scale = Math.max(targetW / vw, targetH / vh);
  const dw = vw * scale;
  const dh = vh * scale;
  ctx.drawImage(video, (targetW - dw) / 2, (targetH - dh) / 2, dw, dh);
  return canvas;
}

/** 从视频某一时刻截一个正方形区域（source 坐标为视频原始像素） */
export function grabSquare(
  video: HTMLVideoElement,
  cx: number,
  cy: number,
  size: number,
  outSize: number,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = outSize;
  canvas.height = outSize;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;
  ctx.drawImage(video, cx - half, cy - half, size, size, 0, 0, outSize, outSize);
  return canvas;
}

export function analysisSize(width: number, height: number, max = 320) {
  const scale = Math.min(1, max / Math.max(width, height));
  return {
    w: Math.max(1, Math.round(width * scale)),
    h: Math.max(1, Math.round(height * scale)),
  };
}
