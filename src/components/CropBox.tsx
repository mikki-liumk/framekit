import { useEffect, useRef } from 'react';
import { getVideo, useStore } from '../store';
import { seekTo } from '../core/video';
import type { Crop } from '../core/types';

const DISP_W = 248;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** 给当前帧手动取景：拖动方框选主体，或缩小方框放大细节 */
export default function CropBox() {
  const frames = useStore((s) => s.frames);
  const activeId = useStore((s) => s.activeId);
  const crops = useStore((s) => s.crops);
  const setCrop = useStore((s) => s.setCrop);
  const info = useStore((s) => s.info);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<{ x: number; y: number; crop: Crop } | null>(null);

  const frame = frames.find((f) => f.id === activeId);
  const crop = activeId != null ? crops[activeId] : undefined;
  const vw = info?.width || 16;
  const vh = info?.height || 9;
  const dispH = Math.max(60, Math.round((DISP_W * vh) / vw));
  const minDisp = Math.min(DISP_W, dispH);

  useEffect(() => {
    const v = getVideo();
    if (!v || !frame) return;
    let cancelled = false;
    void (async () => {
      await seekTo(v, frame.time);
      if (cancelled) return;
      const c = canvasRef.current;
      if (!c) return;
      c.width = DISP_W;
      c.height = dispH;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(v, 0, 0, DISP_W, dispH);
    })();
    return () => {
      cancelled = true;
    };
  }, [frame?.id, dispH]);

  if (!frame || activeId == null) {
    return <p className="muted small">选中一张画面后，可以在这里手动取景。</p>;
  }

  const sidePx = (crop?.side ?? 1) * minDisp;
  const left = ((crop?.cx ?? 0.5) * DISP_W) - sidePx / 2;
  const top = ((crop?.cy ?? 0.5) * dispH) - sidePx / 2;

  return (
    <div className="cropbox">
      <div className="crop-stage" style={{ width: DISP_W, height: dispH }}>
        <canvas ref={canvasRef} />
        {crop && (
          <div
            className="crop-rect"
            style={{ left, top, width: sidePx, height: sidePx }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              dragRef.current = { x: e.clientX, y: e.clientY, crop };
            }}
            onPointerMove={(e) => {
              const d = dragRef.current;
              if (!d) return;
              const halfX = sidePx / 2 / DISP_W;
              const halfY = sidePx / 2 / dispH;
              const cx = clamp(d.crop.cx + (e.clientX - d.x) / DISP_W, halfX, 1 - halfX);
              const cy = clamp(d.crop.cy + (e.clientY - d.y) / dispH, halfY, 1 - halfY);
              setCrop(activeId, { ...d.crop, cx, cy });
            }}
            onPointerUp={() => {
              dragRef.current = null;
            }}
            onPointerCancel={() => {
              dragRef.current = null;
            }}
          >
            <span className="crop-label">拖动</span>
          </div>
        )}
        {!crop && <div className="crop-auto">当前为自动居中裁切</div>}
      </div>

      <div className="crop-actions">
        {crop ? (
          <>
            <label className="field compact">
              <span>取景大小</span>
              <input
                type="range"
                min={0.25}
                max={1}
                step={0.01}
                value={crop.side}
                onChange={(e) => {
                  const side = Number(e.target.value);
                  const halfX = (side * minDisp) / 2 / DISP_W;
                  const halfY = (side * minDisp) / 2 / dispH;
                  setCrop(activeId, {
                    side,
                    cx: clamp(crop.cx, halfX, 1 - halfX),
                    cy: clamp(crop.cy, halfY, 1 - halfY),
                  });
                }}
              />
              <b>{Math.round(crop.side * 100)}%</b>
            </label>
            <button className="btn ghost small" onClick={() => setCrop(activeId, null)}>
              恢复自动居中
            </button>
          </>
        ) : (
          <button className="btn ghost small" onClick={() => setCrop(activeId, { cx: 0.5, cy: 0.5, side: 1 })}>
            手动取景
          </button>
        )}
      </div>
      <p className="muted small">
        手动取景只对这一帧生效，导出时按原分辨率裁切，画面更清楚。
      </p>
    </div>
  );
}
