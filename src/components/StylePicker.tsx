import { useEffect, useState } from 'react';
import { getVideo, useStore } from '../store';
import { grabFrame, seekTo } from '../core/video';
import { applyAdjust, applyStyle, type Style } from '../core/image';

const STYLES: { id: Style; label: string }[] = [
  { id: 'original', label: '原图' },
  { id: 'comic', label: '漫画' },
  { id: 'flat', label: '扁平' },
  { id: 'ink', label: '粗描边' },
  { id: 'mono', label: '黑白' },
  { id: 'halftone', label: '网点' },
  { id: 'print', label: '复古' },
  { id: 'pixel', label: '像素' },
];

/** 用当前帧生成三种风格的缩略图，点哪张就导出哪种 */
export default function StylePicker() {
  const frames = useStore((s) => s.frames);
  const activeId = useStore((s) => s.activeId);
  const style = useStore((s) => s.exportOptions.style);
  const strength = useStore((s) => s.exportOptions.styleStrength);
  const patchExport = useStore((s) => s.patchExport);
  const adjusts = useStore((s) => s.adjust);

  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const frame = frames.find((f) => f.id === activeId);
  const adj = (activeId != null ? adjusts[activeId] : undefined) ?? { brightness: 0, contrast: 0, flip: false };

  useEffect(() => {
    const v = getVideo();
    if (!v || !frame) return;
    let cancelled = false;
    void (async () => {
      await seekTo(v, frame.time);
      if (cancelled) return;
      const base = applyAdjust(grabFrame(v, 160, 160), adj);
      const out: Record<string, string> = {};
      for (const s of STYLES) {
        out[s.id] = applyStyle(base, s.id, strength).toDataURL('image/jpeg', 0.8);
      }
      setThumbs(out);
    })();
    return () => {
      cancelled = true;
    };
  }, [frame?.id, strength, adj.brightness, adj.contrast, adj.flip]);

  return (
    <div className="style-picker">
      <div className="style-tiles">
        {STYLES.map((s) => (
          <button
            key={s.id}
            className={`style-tile ${style === s.id ? 'on' : ''}`}
            onClick={() => patchExport({ style: s.id })}
          >
            {thumbs[s.id] ? <img src={thumbs[s.id]} alt="" /> : <span className="style-ph" />}
            <span className="style-name">{s.label}</span>
          </button>
        ))}
      </div>
      {style !== 'original' && (
        <label className="field compact">
          <span>风格强度</span>
          <input
            type="range"
            min={20}
            max={100}
            step={10}
            value={strength}
            onChange={(e) => patchExport({ styleStrength: Number(e.target.value) })}
          />
          <b>{strength}</b>
        </label>
      )}
      {style !== 'original' && <p className="muted small">强度越高色块越大、线条越重；调到 30 左右接近原画。</p>}
    </div>
  );
}
