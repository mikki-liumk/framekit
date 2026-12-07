import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getVideo, useStore } from '../store';
import { previewSize, renderPreviews, type AssetPreview, type PreviewProgress, type StickerPreview } from '../core/preview';
import { checkConsistency } from '../core/consistency';
import { PROFILES } from '../core/platforms';
import type { Style } from '../core/image';

const STYLE_LABEL: Record<Style, string> = {
  original: '原图',
  animeFace: '动漫·头像',
  animeSoft: '动漫·柔光',
  animeVivid: '动漫·清新',
  animeWarm: '动漫·暖阳',
  animeCool: '动漫·青空',
  animeFilm: '动漫·胶片',
  comic: '漫画·滤镜',
  halftone: '网点·滤镜',
  flat: '平涂',
  ink: '墨线',
  mono: '黑白',
  print: '印刷',
  pixel: '像素',
};

const pad = (n: number) => String(n).padStart(2, '0');
const fmt = (sec: number) => {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
};

type Tab = 'wall' | 'chat' | 'assets' | 'risk';

interface Props {
  onClose: () => void;
  onExport: () => void;
}

function Empty({ busy }: { busy: boolean }) {
  if (busy) return null;
  return (
    <div className="pv-empty">
      <p>还没有选中任何帧。</p>
      <p className="muted small">先在左侧网格里勾选，再回来看整套效果。</p>
    </div>
  );
}

export default function PreviewWall({ onClose, onExport }: Props) {
  const frames = useStore((s) => s.frames);
  const platform = useStore((s) => s.platform);
  const target = useStore((s) => s.target);
  const opts = useStore((s) => s.exportOptions);
  const crops = useStore((s) => s.crops);
  const adjust = useStore((s) => s.adjust);
  const texts = useStore((s) => s.texts);
  const looks = useStore((s) => s.looks);
  const copy = useStore((s) => s.copy);

  const [tab, setTab] = useState<Tab>('wall');
  const [cols, setCols] = useState(() => (window.innerWidth < 700 ? 3 : 4));
  const [darkChat, setDarkChat] = useState(true);
  const [bigSticker, setBigSticker] = useState(false);
  const [stickers, setStickers] = useState<StickerPreview[]>([]);
  const [assets, setAssets] = useState<AssetPreview>({ cover: null, icon: null, banner: null });
  const [warnings, setWarnings] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<(PreviewProgress & { etaSec?: number }) | null>(null);
  const [error, setError] = useState('');
  const [highlight, setHighlight] = useState<number[]>([]);
  const runId = useRef(0);
  const startedAt = useRef(0);

  const selected = useMemo(
    () => frames.filter((f) => f.selected && !f.excluded).sort((a, b) => a.time - b.time),
    [frames],
  );
  const profile = PROFILES[platform];
  const size = previewSize({ ...opts, platform });
  // 一致性只看帧与文案，纯计算，不触发渲染
  const report = useMemo(
    () => checkConsistency(frames, { ...opts, platform }, texts, copy, platform),
    [frames, opts, texts, copy, platform],
  );

  // 任何影响成片的设置变了都重画；只改文字时命中底图缓存，速度很快
  const signature = useMemo(
    () =>
      JSON.stringify({
        ids: selected.map((f) => [f.id, f.time.toFixed(3)]),
        platform,
        stickerSize: opts.stickerSize,
        style: opts.style,
        strength: opts.styleStrength,
        cutout: opts.cutout,
        outline: opts.outline,
        animated: opts.animated,
        coverCutout: opts.coverCutout,
        coverFrameId: opts.coverFrameId,
        bannerFrameId: opts.bannerFrameId,
        text: opts.text,
        texts,
        looks,
        crops,
        adjust,
      }),
    [selected, platform, opts, texts, looks, crops, adjust],
  );

  useEffect(() => {
    document.body.classList.add('modal-open');
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.classList.remove('modal-open');
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  useEffect(() => {
    const run = ++runId.current;
    const v = getVideo();
    const s = useStore.getState();
    const list = s.frames.filter((f) => f.selected && !f.excluded).sort((a, b) => a.time - b.time);
    if (!v || list.length === 0) {
      setStickers([]);
      setBusy(false);
      setProgress(null);
      return;
    }
    let cancelled = false;
    setBusy(true);
    setError('');
    startedAt.current = performance.now();
    setProgress({ done: 0, total: list.length, label: '准备预览' });
    const fullOpts = { ...s.exportOptions, platform: s.platform };
    renderPreviews(
      v,
      s.frames,
      fullOpts,
      s.crops,
      s.adjust,
      s.texts,
      (p) => {
        if (cancelled || run !== runId.current) return;
        const elapsed = (performance.now() - startedAt.current) / 1000;
        const etaSec = p.done > 0 && p.total > p.done ? (elapsed / p.done) * (p.total - p.done) : undefined;
        setProgress({ ...p, etaSec });
      },
      () => cancelled || run !== runId.current,
      s.looks,
    )
      .then((r) => {
        if (run !== runId.current) return;
        setStickers(r.stickers);
        setAssets(r.assets);
        setWarnings(r.warnings);
        setBusy(false);
        setProgress(null);
      })
      .catch((e: Error) => {
        if (run !== runId.current) return;
        setBusy(false);
        setProgress(null);
        if (!e.message.includes('取消')) setError(e.message || '预览生成失败');
      });
    return () => {
      cancelled = true;
    };
    // signature 已经把用到的字段都串起来了
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  const meanings = copy.meanings;
  const pct = progress && progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;
  const focusFrames = (ids: number[]) => {
    setHighlight(ids);
    setTab('wall');
    window.setTimeout(() => {
      document.getElementById(`pv-cell-${ids[0]}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 60);
  };
  const stickerCss = bigSticker ? 180 : 120;

  return createPortal(
    <div className="pv-overlay" role="dialog" aria-modal="true" aria-label="整套预览" onClick={onClose}>
      <div className="pv-sheet" onClick={(e) => e.stopPropagation()}>
        <header className="pv-head">
          <div className="pv-title">
            <h2>整套预览</h2>
            <p className="muted small">
              {selected.length} / {target} 张 · {profile.name} · 按导出顺序 · 主图 {size}px
            </p>
          </div>
          <div className="pv-tabs">
            <button className={tab === 'wall' ? 'on' : ''} onClick={() => setTab('wall')}>
              表情墙
            </button>
            <button className={tab === 'chat' ? 'on' : ''} onClick={() => setTab('chat')}>
              聊天模拟
            </button>
            <button className={tab === 'assets' ? 'on' : ''} onClick={() => setTab('assets')}>
              封面与横幅
            </button>
            <button className={tab === 'risk' ? 'on' : ''} onClick={() => setTab('risk')}>
              一致性
              <i className={`pv-dot ${report.level}`} aria-label={report.label} />
            </button>
          </div>
          <button className="btn ghost small" onClick={onClose}>
            关闭 ✕
          </button>
        </header>

        {busy && progress && (
          <div className="pv-progress">
            <div className="bar">
              <div className="bar-fill" style={{ width: `${pct}%` }} />
            </div>
            <span className="muted small">
              {progress.label}
              {progress.etaSec && progress.etaSec >= 1 ? ` · 约剩 ${Math.ceil(progress.etaSec)} 秒` : ''}
              {opts.style !== 'original' ? ' · 首次跑画风会慢一点，之后改文案不再重算' : ''}
            </span>
          </div>
        )}
        {error && <p className="warn pv-error">{error}</p>}
        {warnings.length > 0 && (
          <ul className="packcheck pv-warnings">
            {warnings.map((w) => (
              <li key={w} className="bad">
                {w}
              </li>
            ))}
          </ul>
        )}

        <div className="pv-body">
          {tab === 'wall' && (
            <>
              <div className="pv-toolbar">
                <div className="seg small">
                  <button className={cols === 4 ? 'on' : ''} onClick={() => setCols(4)}>
                    4 列
                  </button>
                  <button className={cols === 3 ? 'on' : ''} onClick={() => setCols(3)}>
                    3 列
                  </button>
                </div>
                <span className="muted small">格子里的顺序就是投稿时的顺序（按时间码）</span>
              </div>
              {stickers.length === 0 ? (
                <Empty busy={busy} />
              ) : (
                <div className="pv-wall" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
                  {stickers.map((s, i) => (
                    <div
                      className={`pv-cell ${highlight.includes(i + 1) ? 'hl' : ''}`}
                      key={s.id}
                      id={`pv-cell-${i + 1}`}
                    >
                      <div className="checker pv-thumb">
                        <img src={s.url} alt={`第 ${i + 1} 张`} />
                        <span className="pv-index">{pad(i + 1)}</span>
                        {s.gif && <span className="pv-gif">GIF</span>}
                      </div>
                      <div className="pv-meta">
                        <span>{meanings[i] || '未填含义'}</span>
                        <em>{fmt(s.time)}</em>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {tab === 'chat' && (
            <>
              <div className="pv-toolbar">
                <div className="seg small">
                  <button className={darkChat ? 'on' : ''} onClick={() => setDarkChat(true)}>
                    深色
                  </button>
                  <button className={!darkChat ? 'on' : ''} onClick={() => setDarkChat(false)}>
                    浅色
                  </button>
                </div>
                <div className="seg small">
                  <button className={!bigSticker ? 'on' : ''} onClick={() => setBigSticker(false)}>
                    实际大小
                  </button>
                  <button className={bigSticker ? 'on' : ''} onClick={() => setBigSticker(true)}>
                    放大 1.5×
                  </button>
                </div>
                <span className="muted small">微信聊天里表情约 120px 宽，看小尺寸下文字是否还清楚</span>
              </div>
              {stickers.length === 0 ? (
                <Empty busy={busy} />
              ) : (
                <div className="pv-chat-wrap">
                  <div className={`pv-phone ${darkChat ? 'dark' : 'light'}`}>
                    <div className="pv-chat-head">
                      <span className="pv-avatar">{(copy.title || '表')[0]}</span>
                      <div>
                        <b>{copy.title || '我的表情'}</b>
                        <span>{copy.intro || '整套表情预览'}</span>
                      </div>
                    </div>
                    <div className="pv-chat-body">
                      {stickers.map((s, i) => (
                        <div className={`pv-msg ${i % 2 ? 'right' : 'left'}`} key={s.id}>
                          {(i % 4 === 0 || i === stickers.length - 1) && (
                            <span className="pv-time">{fmt(s.time)}</span>
                          )}
                          <div className="pv-bubble" title={meanings[i] || ''}>
                            <img src={s.url} alt={meanings[i] || `表情 ${i + 1}`} style={{ width: stickerCss, height: stickerCss }} />
                          </div>
                          {meanings[i] && <span className="pv-meaning">{meanings[i]}</span>}
                        </div>
                      ))}
                    </div>
                    <div className="pv-chat-input">
                      <span>发消息…</span>
                      <b>发送</b>
                    </div>
                  </div>
                  <aside className="pv-chat-side">
                    <h4>含义词顺序</h4>
                    <ol>
                      {stickers.map((s, i) => (
                        <li key={s.id} className={meanings[i] ? '' : 'miss'}>
                          {meanings[i] || '（未填）'}
                        </li>
                      ))}
                    </ol>
                  </aside>
                </div>
              )}
            </>
          )}

          {tab === 'assets' && (
            <div className="pv-assets">
              <section>
                <h4>表情封面</h4>
                <p className="muted small">
                  {profile.assets.find((a) => a.key === 'cover')?.width ?? 240}px · 透明底（棋盘格是透明部分）
                </p>
                {assets.cover ? (
                  <div className="checker pv-cover">
                    <img src={assets.cover} alt="封面预览" />
                  </div>
                ) : (
                  <Empty busy={busy} />
                )}
                {opts.coverCutout ? null : <p className="warn small">封面抠图已关闭，投稿要求透明底。</p>}
              </section>
              <section>
                <h4>聊天图标</h4>
                <p className="muted small">50×50 · 从封面缩出</p>
                {assets.icon ? (
                  <div className="checker pv-icon">
                    <img src={assets.icon} alt="图标预览" />
                  </div>
                ) : (
                  <Empty busy={busy} />
                )}
              </section>
              <section className="pv-summary">
                <h4>这一套</h4>
                <ul>
                  <li>风格：{STYLE_LABEL[opts.style]}</li>
                  <li>文字：{opts.text.enabled ? `开 · ${opts.text.preset} · ${opts.text.size}px` : '关'}</li>
                  <li>{opts.animated ? '动态 GIF' : '静态 PNG'} · 描边 {opts.outline}px</li>
                  <li>表情抠图：{opts.cutout ? '开' : '关'}</li>
                </ul>
              </section>
              <section className="wide">
                <h4>详情页横幅</h4>
                <p className="muted small">750×400 · 只截原视频画面，不叠加文字</p>
                {assets.banner ? (
                  <div className="pv-banner">
                    <img src={assets.banner} alt="横幅预览" />
                  </div>
                ) : (
                  <p className="muted small">当前平台不需要横幅（抖音只有主图与封面）。</p>
                )}
              </section>
            </div>
          )}
          {tab === 'risk' && (
            <div className="pv-risk">
              <section className={`pv-score-card ${report.level}`}>
                <div
                  className="pv-score"
                  style={{ background: `conic-gradient(var(--risk-color) ${report.score * 3.6}deg, rgba(255,255,255,0.08) 0)` }}
                >
                  <div className="pv-score-inner">
                    <b>{report.score}</b>
                    <span>/100</span>
                  </div>
                </div>
                <div className="pv-score-text">
                  <h3>
                    {report.label}
                    <span className="muted small">重复度 {report.score} 分，越高越容易被判重复</span>
                  </h3>
                  <p>{report.summary}</p>
                  <ul className="pv-stats">
                    <li>
                      <b>{report.stats.count}</b>张
                    </li>
                    <li>
                      <b>{report.stats.nearDup}</b>组接近
                    </li>
                    <li>
                      <b>{Math.round(report.stats.textCoverage * 100)}%</b>有文字
                    </li>
                    <li>
                      <b>{report.stats.uniqueTexts}</b>种文案
                    </li>
                    <li>
                      <b>
                        {report.stats.meaningsFilled}/{report.stats.count}
                      </b>
                      含义词
                    </li>
                  </ul>
                </div>
              </section>

              {report.issues.length === 0 ? (
                <p className="pv-ok">没有发现明显的重复或合规问题，可以放心导出。</p>
              ) : (
                <ul className="pv-issues">
                  {report.issues.map((it) => (
                    <li key={it.title} className={`risk-${it.risk}`}>
                      <span className="pv-risk-chip">{it.risk === 'high' ? '高风险' : it.risk === 'mid' ? '中风险' : '提示'}</span>
                      <div>
                        <b>{it.title}</b>
                        <p>{it.detail}</p>
                      </div>
                      {it.frames && it.frames.length > 0 && (
                        <button className="link" onClick={() => focusFrames(it.frames!)}>
                          在墙上查看
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              {report.pairs.length > 0 && (
                <section className="pv-pairs">
                  <h4>画面最接近的组合</h4>
                  <ul>
                    {report.pairs.slice(0, 8).map((p) => (
                      <li key={`${p.a}-${p.b}`}>
                        <button className="link" onClick={() => focusFrames([p.a, p.b])}>
                          #{pad(p.a)} ↔ #{pad(p.b)}
                        </button>
                        <span>
                          {fmt(p.aTime)} / {fmt(p.bTime)}
                        </span>
                        <em className={p.distance <= 2 ? 'bad' : ''}>
                          距离 {p.distance}
                          {p.textDiff ? ' · 文案不同' : ''}
                        </em>
                      </li>
                    ))}
                  </ul>
                  {report.pairs.length > 8 && <p className="muted small">只列出最接近的 8 组。</p>}
                </section>
              )}

              <p className="muted small">
                重复度按 64 位 dHash 距离计算：≤2 视为几乎相同，&lt;8 视为构图接近。平台审核规则会调整，最终以审核结果为准。
              </p>
            </div>
          )}
        </div>

        <footer className="pv-foot">
          <span className="muted small">
            {opts.animated ? 'GIF 预览只显示首帧，导出时才是逐帧动画；' : ''}
            预览和导出走同一套裁切与画风，改文字只重画文字。
          </span>
          <div className="pv-foot-btns">
            <button className="btn ghost small" onClick={onClose}>
              继续调整
            </button>
            <button
              className="btn primary small"
              disabled={busy || selected.length === 0}
              onClick={() => {
                onClose();
                onExport();
              }}
            >
              去导出 {selected.length} 张
            </button>
          </div>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
