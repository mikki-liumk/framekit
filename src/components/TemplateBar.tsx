import { useState } from 'react';
import { useStore } from '../store';
import { TEMPLATES } from '../core/templates';

/** 一键套用整套版式；只改样式组合，不动选帧、取景和文字内容 */
export default function TemplateBar() {
  const opts = useStore((s) => s.exportOptions);
  const looks = useStore((s) => s.looks);
  const patchExport = useStore((s) => s.patchExport);
  const [applied, setApplied] = useState('');
  const exceptions = Object.keys(looks).length;

  const apply = (id: string) => {
    const tpl = TEMPLATES.find((t) => t.id === id);
    if (!tpl) return;
    const { text, ...rest } = tpl.patch;
    patchExport({ ...rest, text: { ...opts.text, ...text } });
    setApplied(`${tpl.label} 已套用到全局${exceptions > 0 ? `，${exceptions} 张单帧例外未动` : ''}`);
  };

  return (
    <div className="tpl-bar">
      <div className="tpl-head">
        <b>整套版式</b>
        <span className="muted small">只改样式，文字内容和选帧不动</span>
      </div>
      <div className="tpl-row">
        {TEMPLATES.map((t) => (
          <button key={t.id} className="tpl-chip" onClick={() => apply(t.id)} title={t.note}>
            <b>{t.label}</b>
            <span>{t.note}</span>
          </button>
        ))}
      </div>
      {applied && <p className="muted small">{applied}</p>}
    </div>
  );
}
