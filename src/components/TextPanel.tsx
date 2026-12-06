import { useEffect, useMemo, useRef, useState } from 'react';
import { getVideo, useStore } from '../store';
import { grabFrame, seekTo } from '../core/video';
import { addText, applyAdjust } from '../core/image';
import type { TextPos } from '../core/types';

const POSITIONS: { id: TextPos; label: string }[] = [
  { id: 'top-left', label: '左上' },
  { id: 'top', label: '上' },
  { id: 'top-right', label: '右上' },
  { id: 'left', label: '左' },
  { id: 'center', label: '中' },
  { id: 'right', label: '右' },
  { id: 'bottom-left', label: '左下' },
  { id: 'bottom', label: '下' },
  { id: 'bottom-right', label: '右下' },
];

function fmt(sec: number) {
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(1).padStart(4, '0');
  return `${m}:${s}`;
}

/** 图上文字：全局一段文字 + 可选按帧单独覆盖 */
export default function TextPanel() {
  const text = useStore((s) => s.exportOptions.text);
  const patchExport = useStore((s) => s.patchExport);
  const frames = useStore((s) => s.frames);
  const activeId = useStore((s) => s.activeId);
  const adjusts = useStore((s) => s.adjust);
  const texts = useStore((s) => s.texts);
  const setFrameText = useStore((s) => s.setFrameText);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [showPerFrame, setShowPerFrame] = useState(false);

  const selected = useMemo(
    () => frames.filter((f) => f.selected && !f.excluded).sort((a, b) => a.time - b.time),
    [frames],
  );
  const frame = frames.find((f) => f.id === activeId);
  const adj = (activeId != null ? adjusts[activeId] : undefined) ?? { brightness: 0, contrast: 0, flip: false };
  const previewText = activeId != null ? texts[activeId] : undefined;

  // 用当前帧实时预览文字效果（只看文字位置和字号，不带 AI 风格）
  useEffect(() => {
    const v = getVideo();
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    let cancelled = false;
    const timer = setTimeout(() => {
      void (async () => {
        if (!v || !frame) {
          ctx.clearRect(0, 0, c.width, c.height);
          return;
        }
        await seekTo(v, frame.time);
        if (cancelled) return;
        const base = applyAdjust(grabFrame(v, 240, 240), adj);
        const out = addText(base, { ...text, enabled: true }, previewText);
        ctx.clearRect(0, 0, c.width, c.height);
        ctx.drawImage(out, 0, 0, c.width, c.height);
      })();
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [frame?.id, text.content, text.size, text.color, text.stroke, text.strokeColor, text.position, previewText, adj.brightness, adj.contrast, adj.flip]);

  const set = (p: Partial<typeof text>) => patchExport({ text: { ...text, ...p } });

  return (
    <section>
      <div className="section-head">
        <h3>图上文字</h3>
        <label className="switch inline">
          <input type="checkbox" checked={text.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
          <span>{text.enabled ? '开' : '关'}</span>
        </label>
      </div>
      {text.enabled ? (
        <>
          <div className="text-preview-row">
            <canvas ref={canvasRef} width={240} height={240} className="text-preview" />
            <div className="text-preview-side">
              <textarea
                rows={2}
                value={text.content}
                maxLength={40}
                placeholder="输入一句话，回车可换行"
                onChange={(e) => set({ content: e.target.value })}
              />
              <div className="text-colors">
                <label className="color-field" title="文字颜色">
                  <input type="color" value={text.color} onChange={(e) => set({ color: e.target.value })} />
                  <span>字色</span>
                </label>
                <label className="color-field" title="描边颜色">
                  <input type="color" value={text.strokeColor} onChange={(e) => set({ strokeColor: e.target.value })} />
                  <span>描边</span>
                </label>
              </div>
            </div>
          </div>

          <label className="field compact">
            <span>字号</span>
            <input
              type="range"
              min={16}
              max={56}
              step={2}
              value={text.size}
              onChange={(e) => set({ size: Number(e.target.value) })}
            />
            <b>{text.size}</b>
          </label>
          <label className="field compact">
            <span>描边</span>
            <input
              type="range"
              min={0}
              max={8}
              step={1}
              value={text.stroke}
              onChange={(e) => set({ stroke: Number(e.target.value) })}
            />
            <b>{text.stroke}px</b>
          </label>

          <div className="pos-grid" role="group" aria-label="文字位置">
            {POSITIONS.map((p) => (
              <button
                key={p.id}
                className={text.position === p.id ? 'on' : ''}
                onClick={() => set({ position: p.id })}
                title={p.label}
              >
                {p.label}
              </button>
            ))}
          </div>

          <button className="link" onClick={() => setShowPerFrame((v) => !v)}>
            {showPerFrame ? '收起按帧文字' : `给某一帧单独写文字（已选 ${selected.length} 张）`}
          </button>
          {showPerFrame && (
            <div className="perframe-list">
              {selected.length === 0 && <p className="muted small">还没选帧</p>}
              {selected.map((f, i) => (
                <label key={f.id} className={`perframe-row ${f.id === activeId ? 'cur' : ''}`}>
                  <span>
                    #{String(i + 1).padStart(2, '0')} · {fmt(f.time)}
                  </span>
                  <input
                    value={texts[f.id] ?? ''}
                    maxLength={40}
                    placeholder={text.content || '沿用上面这段'}
                    onChange={(e) => setFrameText(f.id, e.target.value)}
                    onFocus={() => useStore.getState().setActive(f.id)}
                  />
                </label>
              ))}
            </div>
          )}

          <p className="muted small">
            文字只加在表情图上，封面、横幅、聊天图标保持干净。微信允许图上文字，但整套只是文字不同会被判重复。
          </p>
        </>
      ) : (
        <p className="muted small">默认不加字。打开后可以写一句话、调字号颜色描边，还能给某一帧单独换字。</p>
      )}
    </section>
  );
}
