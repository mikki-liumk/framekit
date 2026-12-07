import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store';
import { PROFILES } from '../core/platforms';
import { checkConsistency } from '../core/consistency';
import CropBox from './CropBox';
import StylePicker from './StylePicker';
import TextPanel from './TextPanel';
import PreviewWall from './PreviewWall';

function fmt(sec: number) {
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(1).padStart(4, '0');
  return `${m}:${s}`;
}

/** 含义词用空格分隔，保留原始输入避免边打边被清理掉空格 */
function MeaningsInput({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState(value.join(' '));
  useEffect(() => {
    const parsed = text.split(/\s+/).filter(Boolean).join(' ');
    if (parsed !== value.join(' ')) setText(value.join(' '));
  }, [value]);
  return (
    <textarea
      rows={3}
      value={text}
      placeholder="开心 无语 震惊"
      onChange={(e) => {
        setText(e.target.value);
        onChange(e.target.value.split(/\s+/).filter(Boolean));
      }}
    />
  );
}

export default function Inspector() {
  const frames = useStore((s) => s.frames);
  const platform = useStore((s) => s.platform);
  const setPlatform = useStore((s) => s.setPlatform);
  const target = useStore((s) => s.target);
  const setTarget = useStore((s) => s.setTarget);
  const opts = useStore((s) => s.exportOptions);
  const patchExport = useStore((s) => s.patchExport);
  const copy = useStore((s) => s.copy);
  const texts = useStore((s) => s.texts);
  const patchCopy = useStore((s) => s.patchCopy);
  const fillCopy = useStore((s) => s.fillCopy);
  const runExport = useStore((s) => s.runExport);
  const exporting = useStore((s) => s.exporting);
  const result = useStore((s) => s.result);
  const [previewOpen, setPreviewOpen] = useState(false);

  const selected = useMemo(
    () => frames.filter((f) => f.selected && !f.excluded).sort((a, b) => a.time - b.time),
    [frames],
  );
  const profile = PROFILES[platform];
  const bad = result ? result.files.filter((f) => !f.ok) : [];
  const risk = useMemo(
    () => checkConsistency(frames, { ...opts, platform }, texts, copy, platform),
    [frames, opts, texts, copy, platform],
  );

  const zipUrl = useMemo(() => (result ? URL.createObjectURL(result.zip) : null), [result]);
  useEffect(() => () => {
    if (zipUrl) URL.revokeObjectURL(zipUrl);
  }, [zipUrl]);

  return (
    <div className="inspector">
      <section>
        <h3>平台</h3>
        <div className="seg">
          <button className={platform === 'wechat' ? 'on' : ''} onClick={() => setPlatform('wechat')}>
            微信
          </button>
          <button className={platform === 'douyin' ? 'on' : ''} onClick={() => setPlatform('douyin')}>
            抖音
          </button>
        </div>
        <p className="muted small">{profile.tagline}</p>
      </section>

      <section>
        <h3>一套多少张</h3>
        <div className="seg">
          {profile.counts.map((n) => (
            <button key={n} className={target === n ? 'on' : ''} onClick={() => setTarget(n)}>
              {n}
            </button>
          ))}
        </div>
        {platform === 'wechat' ? (
          <label className="field compact">
            <span>自定义</span>
            <input
              type="number"
              min={8}
              max={24}
              value={target}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (!Number.isFinite(n)) return;
                setTarget(Math.min(24, Math.max(8, Math.round(n))));
              }}
            />
            <b>张</b>
          </label>
        ) : (
          <p className="muted small">抖音只能提交 8 / 16 / 24 张</p>
        )}
      </section>

      <section>
        <h3>加工</h3>
        <StylePicker />
        <CropBox />
        <TextPanel />
        <label className="switch">
          <input
            type="checkbox"
            checked={opts.animated}
            onChange={(e) => patchExport({ animated: e.target.checked })}
          />
          <span>做成动态 GIF</span>
        </label>
        {opts.animated && (
          <label className="field compact">
            <span>单张时长</span>
            <input
              type="range"
              min={0.4}
              max={1.6}
              step={0.1}
              value={opts.gifDuration}
              onChange={(e) => patchExport({ gifDuration: Number(e.target.value) })}
            />
            <b>{opts.gifDuration.toFixed(1)}s</b>
          </label>
        )}
        <label className="switch">
          <input type="checkbox" checked={opts.cutout} onChange={(e) => patchExport({ cutout: e.target.checked })} />
          <span>表情也抠掉纯色背景</span>
        </label>
        <p className="muted small">默认原图直出。只有纯色背景时才建议开抠图，浅色主体容易被一起抠掉。</p>
        <label className="switch">
          <input
            type="checkbox"
            checked={opts.coverCutout}
            onChange={(e) => patchExport({ coverCutout: e.target.checked })}
          />
          <span>封面与图标自动抠透明底</span>
        </label>
        <label className="field compact">
          <span>描边</span>
          <input
            type="range"
            min={0}
            max={4}
            step={1}
            value={opts.outline}
            onChange={(e) => patchExport({ outline: Number(e.target.value) })}
          />
          <b>{opts.outline}px</b>
        </label>
        <p className="muted small">封面和图标不能有白描边，主图可自行决定</p>
        <label className="switch">
          <input
            type="checkbox"
            checked={opts.exportOriginals}
            onChange={(e) => patchExport({ exportOriginals: e.target.checked })}
          />
          <span>同时导出原图</span>
        </label>
      </section>

      <section>
        <h3>封面与横幅取自</h3>
        <select
          value={opts.coverFrameId ?? selected[0]?.id ?? ''}
          onChange={(e) => patchExport({ coverFrameId: Number(e.target.value) })}
        >
          {selected.map((f, i) => (
            <option key={f.id} value={f.id}>
              #{String(i + 1).padStart(2, '0')} · {fmt(f.time)}
            </option>
          ))}
        </select>
        {profile.assets.some((a) => a.key === 'banner') && (
          <select
            className="mt"
            value={opts.bannerFrameId ?? selected[0]?.id ?? ''}
            onChange={(e) => patchExport({ bannerFrameId: Number(e.target.value) })}
          >
            {selected.map((f, i) => (
              <option key={f.id} value={f.id}>
                横幅 · #{String(i + 1).padStart(2, '0')} · {fmt(f.time)}
              </option>
            ))}
          </select>
        )}
      </section>

      <section>
        <div className="section-head">
          <h3>投稿文案</h3>
          <button className="link" onClick={fillCopy}>
            一键填充
          </button>
        </div>
        <label className="field stacked">
          <span>
            名称 <em>{copy.title.length}/{profile.copy.title}</em>
          </span>
          <input
            value={copy.title}
            maxLength={profile.copy.title}
            placeholder="不超过 8 个汉字"
            onChange={(e) => patchCopy({ title: e.target.value })}
          />
        </label>
        <label className="field stacked">
          <span>
            介绍 <em>{copy.intro.length}/{profile.copy.intro}</em>
          </span>
          <textarea
            rows={2}
            value={copy.intro}
            maxLength={profile.copy.intro}
            placeholder="一句话说清这套表情的特点"
            onChange={(e) => patchCopy({ intro: e.target.value })}
          />
        </label>
        <label className="field stacked">
          <span>
            版权 <em>{copy.copyright.length}/{profile.copy.copyright}</em>
          </span>
          <input
            value={copy.copyright}
            maxLength={profile.copy.copyright}
            placeholder="设计师或工作室名称"
            onChange={(e) => patchCopy({ copyright: e.target.value })}
          />
        </label>
        <label className="field stacked">
          <span>含义词（按顺序，空格分隔）</span>
          <MeaningsInput value={copy.meanings} onChange={(meanings) => patchCopy({ meanings })} />
        </label>
      </section>

      <section>
        <h3>导出检查</h3>
        <ul className="specs">
          {profile.assets.map((a) => (
            <li key={a.key}>
              <span>{a.label}</span>
              <b>
                {a.width}×{a.height} · ≤{a.maxKB}KB
              </b>
            </li>
          ))}
        </ul>
      </section>

      <button
        className="btn ghost wide preview-entry"
        disabled={selected.length === 0}
        onClick={() => setPreviewOpen(true)}
      >
        先看整套效果 · 表情墙 / 聊天模拟
        {selected.length > 0 && <span className={`entry-risk ${risk.level}`}>重复风险 {risk.label}</span>}
      </button>

      <button className="btn primary wide" disabled={exporting || selected.length === 0} onClick={() => void runExport()}>
        {exporting ? '正在打包…' : `导出 ${selected.length} 张素材包`}
      </button>

      {previewOpen && (
        <PreviewWall onClose={() => setPreviewOpen(false)} onExport={() => void runExport()} />
      )}

      {result && (
        <section className="result">
          <h3>导出完成</h3>
          {result.stale && <p className="warn">设置已修改，下面是上一次的导出结果，重新导出后更新。</p>}
          <a className="btn primary wide" href={zipUrl ?? '#'} download={result.zipName}>
            下载 {result.zipName}
          </a>
          {result.warnings && result.warnings.length > 0 && (
            <ul className="packcheck">
              {result.warnings.map((w) => (
                <li key={w} className="bad">
                  {w}
                </li>
              ))}
            </ul>
          )}
          <ul className="packcheck">
            {result.packIssues.length === 0 ? (
              <li className="ok">整包检查通过：张数、文案、含义词都对得上</li>
            ) : (
              result.packIssues.map((p) => (
                <li key={p} className="bad">
                  {p}
                </li>
              ))
            )}
          </ul>
          {bad.length > 0 && (
            <button
              className="btn ghost wide"
              onClick={() => {
                if (bad.some((f) => f.issues.some((i) => i.includes('未抠图')))) patchExport({ cutout: true });
                setTimeout(() => void runExport(), 60);
              }}
            >
              一键修复（自动抠图）后重导
            </button>
          )}
          <ul className="filelist">
            {result.files.map((f) => (
              <li key={f.path} className={f.ok ? 'ok' : 'bad'}>
                <span className="fname">{f.path}</span>
                <span className="fmeta">
                  {f.w > 0 ? `${f.w}×${f.h} · ` : ''}
                  {(f.blob.size / 1024).toFixed(0)}KB
                </span>
                {!f.ok && <span className="fissue">{f.issues[0]}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
