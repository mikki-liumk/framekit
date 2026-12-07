import { useEffect, useRef, useState } from 'react';
import { getVideo, useStore } from '../store';
import { grabFrame, seekTo } from '../core/video';
import { applyAdjust, applyStyle, styleImage, isAiStyle, aiSpeedHint, aiTotalHint, type Style } from '../core/image';
import { AI_MODELS } from '../core/ai';

interface StyleDef {
  id: Style;
  label: string;
  preview?: string;
  note?: string;
}

const STYLES: StyleDef[] = [
  { id: 'original', label: '原图' },
  { id: 'animeFace', label: '动漫·头像', preview: 'models/preview-face.jpg', note: '人脸细节保留最好' },
  { id: 'animeSoft', label: '动漫·柔光', preview: 'models/preview-soft.jpg', note: '肤色更柔、对比更淡' },
  { id: 'animeVivid', label: '动漫·清新', preview: 'models/preview-vivid.jpg', note: '猫狗、食物、风景' },
  { id: 'animeWarm', label: '动漫·暖阳', preview: 'models/preview-warm.jpg', note: '清新 + 黄昏暖调' },
  { id: 'animeCool', label: '动漫·青空', preview: 'models/preview-cool.jpg', note: '清新 + 冷调蓝天' },
  { id: 'animeFilm', label: '动漫·胶片', preview: 'models/preview-film.jpg', note: '清新 + 胶片褪色' },
  { id: 'comic', label: '漫画·滤镜' },
  { id: 'halftone', label: '网点·滤镜' },
];

/** 风格缩略图 + AI 风格现场预览 */
export default function StylePicker({ onlyThis = false }: { onlyThis?: boolean }) {
  const frames = useStore((s) => s.frames);
  const activeId = useStore((s) => s.activeId);
  const globalStyle = useStore((s) => s.exportOptions.style);
  const globalStrength = useStore((s) => s.exportOptions.styleStrength);
  const look = useStore((s) => (s.activeId != null ? s.looks[s.activeId] : undefined));
  const patchExport = useStore((s) => s.patchExport);
  const setFrameLook = useStore((s) => s.setFrameLook);
  const adjusts = useStore((s) => s.adjust);
  // 「仅此帧」打开时，选风格只写进当前帧的例外
  const single = onlyThis && activeId != null;
  const style = single ? look?.style ?? globalStyle : globalStyle;
  const strength = single ? look?.styleStrength ?? globalStrength : globalStrength;
  const setStyle = (patch: { style?: Style; styleStrength?: number }) => {
    if (single) setFrameLook(activeId, patch);
    else patchExport(patch);
  };

  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [load, setLoad] = useState(0);
  const [preview, setPreview] = useState<{ key: string; url: string } | null>(null);
  const [err, setErr] = useState('');
  const [offlineWarn, setOfflineWarn] = useState(false);
  const runId = useRef(0);
  /** 预览结果缓存：同一帧同一风格来回切换时不用再推理 */
  const cache = useRef(new Map<string, string>());
  const selectedCount = frames.filter((f) => f.selected && !f.excluded).length;

  const frame = frames.find((f) => f.id === activeId);
  const adj = (activeId != null ? adjusts[activeId] : undefined) ?? { brightness: 0, contrast: 0, flip: false };
  const ai = isAiStyle(style);

  // 断网且模型没缓存过时提前说清楚，别让用户等到报错
  useEffect(() => {
    setOfflineWarn(false);
    if (!isAiStyle(style) || navigator.onLine) return;
    let cancelled = false;
    void (async () => {
      try {
        const cache = await caches.open('framekit-models-v1');
        const hit = await cache.match(`models/${AI_MODELS[style].file}`);
        if (!hit && !cancelled) setOfflineWarn(true);
      } catch {
        if (!cancelled) setOfflineWarn(true);
      }
    })();
    const online = () => setOfflineWarn(false);
    window.addEventListener('online', online);
    return () => {
      cancelled = true;
      window.removeEventListener('online', online);
    };
  }, [style]);

  useEffect(() => {
    const v = getVideo();
    if (!v || !frame) return;
    let cancelled = false;
    void (async () => {
      await seekTo(v, frame.time);
      if (cancelled) return;
      const base = applyAdjust(grabFrame(v, 160, 160), adj);
      const out: Record<string, string> = { original: base.toDataURL('image/jpeg', 0.8) };
      for (const s of STYLES) {
        if (isAiStyle(s.id) || s.id === 'original') continue;
        out[s.id] = applyStyle(base, s.id, strength).toDataURL('image/jpeg', 0.8);
      }
      setThumbs(out);
    })();
    return () => {
      cancelled = true;
    };
  }, [frame?.id, strength, adj.brightness, adj.contrast, adj.flip]);

  // AI 风格预览：换帧或换风格时作废旧结果
  const previewKey = ai && frame ? `${style}-${frame.id}` : '';
  const previewUrl = preview && preview.key === previewKey ? preview.url : '';

  const runPreview = async () => {
    const v = getVideo();
    if (!v || !frame || !isAiStyle(style)) return;
    // 断网且模型没缓存：直接给可读提示，不去撞 fetch
    if (!navigator.onLine) {
      let cached = false;
      try {
        const c = await caches.open('framekit-models-v1');
        cached = Boolean(await c.match(`models/${AI_MODELS[style].file}`));
      } catch {
        cached = false;
      }
      if (!cached) {
        setOfflineWarn(true);
        setErr('');
        setBusy(false);
        return;
      }
    }
    const id = ++runId.current;
    setBusy(true);
    setErr('');
    setLoad(0);
    try {
      await seekTo(v, frame.time);
      const base = applyAdjust(grabFrame(v, 240, 240), adj);
      const out = await styleImage(base, style, strength, (p) => {
        if (id === runId.current) setLoad(p);
      });
      if (id !== runId.current) return;
      const url = out.toDataURL('image/jpeg', 0.88);
      cache.current.set(previewKey, url);
      if (cache.current.size > 12) cache.current.delete(cache.current.keys().next().value as string);
      setPreview({ key: previewKey, url });
    } catch (e) {
      if (id === runId.current) setErr(e instanceof Error ? e.message : '预览失败');
    } finally {
      if (id === runId.current) setBusy(false);
    }
  };

  // 换风格时先看缓存，没有再自动生成一次，省掉“预览当前帧”这一步
  useEffect(() => {
    if (!ai || !frame || offlineWarn) return;
    const hit = cache.current.get(previewKey);
    if (hit) {
      setPreview({ key: previewKey, url: hit });
      return;
    }
    void runPreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey, offlineWarn]);

  const phText = busy ? (load > 0 && load < 1 ? `下载模型 ${Math.round(load * 100)}%` : '生成中…') : '尚未预览';

  return (
    <div className="style-picker">
      <div className="style-tiles">
        {STYLES.map((s) => {
          const thumb = s.preview ?? thumbs[s.id];
          return (
            <button
              key={s.id}
              className={`style-tile ${style === s.id ? 'on' : ''}`}
              onClick={() => setStyle({ style: s.id })}
              title={s.note}
            >
              {thumb ? <img src={thumb} alt="" /> : <span className="style-ph" />}
              {s.preview && <i className="style-badge">AI</i>}
              <span className="style-name">{s.label}</span>
            </button>
          );
        })}
      </div>

      {ai && (
        <div className="ai-box">
          {offlineWarn && (
            <p className="warn small">当前离线，这个风格要先联网下载一次模型（约 8MB），下载过后离线也能用。</p>
          )}
          <p className="muted small">
            {AI_MODELS[style].hint}。{aiSpeedHint(style)}；模型在本机运行，图片不上传。
          </p>
          <div className="ai-preview">
            {previewUrl ? <img src={previewUrl} alt="风格预览" /> : <span className="style-ph">{phText}</span>}
            <button className="btn small" onClick={() => void runPreview()} disabled={busy || !frame}>
              {busy ? '处理中…' : previewUrl ? '重新预览' : '预览当前帧'}
            </button>
          </div>
          {err && <p className="warn small">{err}</p>}
          <p className="muted small">
            导出 {selectedCount} 张{aiTotalHint(style, selectedCount)}（含封面、图标、横幅），可随时停止。
            {selectedCount === 0 && '（还没选帧，先去中间网格挑几张）'}
          </p>
        </div>
      )}

      {!ai && style !== 'original' && (
        <label className="field compact">
          <span>风格强度</span>
          <input
            type="range"
            min={20}
            max={100}
            step={10}
            value={strength}
            onChange={(e) => setStyle({ styleStrength: Number(e.target.value) })}
          />
          <b>{strength}</b>
        </label>
      )}
      {!ai && style !== 'original' && <p className="muted small">强度越高色块越大、线条越重；调到 30 左右接近原画。</p>}
    </div>
  );
}
