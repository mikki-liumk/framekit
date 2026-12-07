import { useEffect, useMemo, useRef, useState } from 'react';
import { getVideo, useStore } from '../store';
import { grabFrame, seekTo } from '../core/video';
import { addText, applyAdjust } from '../core/image';
import type { TextPos } from '../core/types';
import { FONTS, TEXT_PRESETS, ensureTextFont, loadCustomPresets, saveCustomPresets, type CustomPreset } from '../core/text';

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

/** 颜色选择器只认 #rrggbb，胶囊底色带透明度，取个近似值即可 */
function toHex(color: string): string {
  if (color.startsWith('#')) return color.slice(0, 7);
  const m = color.match(/rgba?\(([^)]+)\)/);
  if (!m) return '#000000';
  const [r, g, b] = m[1].split(',').map((v) => Number(v.trim()));
  const h = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

function hexToRgba(hex: string, alpha: number): string {
  const n = parseInt(hex.replace('#', ''), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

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
  const [custom, setCustom] = useState<CustomPreset[]>(() => loadCustomPresets());
  const [saving, setSaving] = useState(false);
  const [presetName, setPresetName] = useState('');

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
        await ensureTextFont(text.font);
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
  }, [
    frame?.id,
    text.content,
    text.size,
    text.color,
    text.stroke,
    text.strokeColor,
    text.position,
    text.font,
    text.vertical,
    text.gradient,
    text.color2,
    text.sticker,
    text.stickerColor,
    text.bg,
    text.bgColor,
    text.shadow,
    text.wobble,
    previewText,
    adj.brightness,
    adj.contrast,
    adj.flip,
  ]);

  // 手动改任何样式字段后取消预设高亮，避免让人以为还是原预设
  const STYLE_KEYS: (keyof typeof text)[] = [
    'size', 'color', 'stroke', 'strokeColor', 'position', 'font', 'bg', 'bgColor',
    'shadow', 'wobble', 'vertical', 'gradient', 'color2', 'sticker', 'stickerColor',
    'stickerTilt', 'stickerWaves',
  ];
  const set = (p: Partial<typeof text>) => {
    const styleChanged = Object.keys(p).some((k) => STYLE_KEYS.includes(k as keyof typeof text));
    patchExport({
      text: { ...text, ...p, ...(styleChanged && !('preset' in p) ? { preset: 'custom' as const } : {}) },
    });
  };

  const applyCustom = (c: CustomPreset) => patchExport({ text: { ...text, ...c.spec, enabled: true } });

  const presetFileRef = useRef<HTMLInputElement>(null);
  const exportPresets = () => {
    const blob = new Blob([JSON.stringify(custom, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'framekit-text-presets.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const importPresets = async (file: File) => {
    try {
      const list = JSON.parse(await file.text()) as CustomPreset[];
      if (!Array.isArray(list)) throw new Error('not array');
      const merged = [...custom];
      for (const c of list) {
        if (!c || !c.id || !c.label || !c.spec) continue;
        const i = merged.findIndex((x) => x.label === c.label);
        if (i >= 0) merged[i] = c;
        else merged.push(c);
      }
      setCustom(merged);
      saveCustomPresets(merged);
    } catch {
      alert('导入失败：请选择本工具导出的预设 JSON 文件。');
    }
  };

  const saveCustom = () => {
    const label = presetName.trim() || `我的样式 ${custom.length + 1}`;
    const { content: _c, enabled: _e, ...spec } = text;
    const item: CustomPreset = { id: `c${Date.now()}`, label: label.slice(0, 8), spec };
    // 同名样式直接覆盖，避免列表里堆一串同名 chip
    const list = [...custom.filter((c) => c.label !== item.label), item];
    setCustom(list);
    saveCustomPresets(list);
    setPresetName('');
    setSaving(false);
  };

  const removeCustom = (id: string) => {
    const list = custom.filter((c) => c.id !== id);
    setCustom(list);
    saveCustomPresets(list);
  };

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
          <div className="preset-row">
            {TEXT_PRESETS.map((p) => (
              <button
                key={p.id}
                className={`preset-chip ${text.preset === p.id ? 'on' : ''}`}
                onClick={() => patchExport({ text: { ...text, ...p.patch, preset: p.id } })}
              >
                {p.label}
              </button>
            ))}
            {custom.map((c) => (
              <span key={c.id} className="preset-chip custom">
                <button className="chip-apply" onClick={() => applyCustom(c)} title="套用这个样式">
                  {c.label}
                </button>
                <button className="chip-del" onClick={() => removeCustom(c.id)} title="删除这个预设">
                  ×
                </button>
              </span>
            ))}
          </div>
          {saving ? (
            <div className="save-preset-row">
              <input
                autoFocus
                value={presetName}
                maxLength={8}
                placeholder="给样式起个名字，如：我的黄字"
                onChange={(e) => setPresetName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') saveCustom();
                  if (e.key === 'Escape') setSaving(false);
                }}
              />
              <button className="btn small" onClick={saveCustom}>
                保存
              </button>
            </div>
          ) : (
            <button className="link" onClick={() => setSaving(true)}>
              ＋ 把当前样式存为预设
            </button>
          )}
          <div className="preset-io">
            <button className="link" onClick={exportPresets} disabled={custom.length === 0}>
              导出预设
            </button>
            <button className="link" onClick={() => presetFileRef.current?.click()}>
              导入预设
            </button>
            <input
              ref={presetFileRef}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void importPresets(f);
                e.target.value = '';
              }}
            />
          </div>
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

          <div className="text-font-row">
            <label className="field compact grow">
              <span>字体</span>
              <select value={text.font} onChange={(e) => set({ font: e.target.value as typeof text.font })}>
                {FONTS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="switch inline" title="每个字轻微歪斜，像手写">
              <input type="checkbox" checked={text.wobble} onChange={(e) => set({ wobble: e.target.checked })} />
              <span>手写感</span>
            </label>
          </div>
          <div className="deco-row">
            <label className="switch inline" title="一行字变成一列，多行从右往左">
              <input type="checkbox" checked={text.vertical} onChange={(e) => set({ vertical: e.target.checked })} />
              <span>竖排</span>
            </label>
            <label className="switch inline" title="字色从浅到深渐变">
              <input type="checkbox" checked={text.gradient} onChange={(e) => set({ gradient: e.target.checked })} />
              <span>渐变</span>
            </label>
            <label className="switch inline" title="文字块外面加一圈波浪边">
              <input type="checkbox" checked={text.sticker} onChange={(e) => set({ sticker: e.target.checked })} />
              <span>贴纸边</span>
            </label>
          </div>
          {text.vertical && text.content.split('\n').some((l) => Array.from(l).length > 8) && (
            <p className="muted small">竖排一列最多约 8 个字，再多会自动缩小；长句建议回车分成两列。</p>
          )}
          {(text.gradient || text.sticker) && (
            <div className="text-colors">
              {text.gradient && (
                <label className="color-field" title="渐变尾色（顶部用字色）">
                  <input type="color" value={toHex(text.color2)} onChange={(e) => set({ color2: e.target.value })} />
                  <span>渐变尾色</span>
                </label>
              )}
              {text.sticker && (
                <label className="color-field" title="贴纸底色">
                  <input type="color" value={toHex(text.stickerColor)} onChange={(e) => set({ stickerColor: e.target.value })} />
                  <span>贴纸底色</span>
                </label>
              )}
            </div>
          )}
          {text.sticker && (
            <>
              <label className="field compact">
                <span>贴纸倾斜</span>
                <input
                  type="range"
                  min={-10}
                  max={10}
                  step={0.5}
                  value={text.stickerTilt ?? -2.6}
                  onChange={(e) => set({ stickerTilt: Number(e.target.value) })}
                />
                <b>{(text.stickerTilt ?? -2.6).toFixed(1)}°</b>
              </label>
              <label className="field compact">
                <span>波浪密度</span>
                <input
                  type="range"
                  min={0.5}
                  max={2}
                  step={0.1}
                  value={text.stickerWaves ?? 1}
                  onChange={(e) => set({ stickerWaves: Number(e.target.value) })}
                />
                <b>{(text.stickerWaves ?? 1).toFixed(1)}×</b>
              </label>
            </>
          )}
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

          <div className="text-font-row">
            <label className="field compact grow">
              <span>背景</span>
              <select value={text.bg} onChange={(e) => set({ bg: e.target.value as typeof text.bg })}>
                <option value="none">无</option>
                <option value="capsule">黑底胶囊</option>
                <option value="marker">荧光笔</option>
              </select>
            </label>
            <label className="color-field" title="背景颜色">
              <input
                type="color"
                value={toHex(text.bgColor)}
                onChange={(e) => set({ bgColor: text.bg === 'none' ? e.target.value : hexToRgba(e.target.value, text.bg === 'marker' ? 0.85 : 0.72) })}
              />
              <span>底色</span>
            </label>
          </div>
          <label className="field compact">
            <span>投影</span>
            <input
              type="range"
              min={0}
              max={12}
              step={1}
              value={text.shadow}
              onChange={(e) => set({ shadow: Number(e.target.value) })}
            />
            <b>{text.shadow}</b>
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
