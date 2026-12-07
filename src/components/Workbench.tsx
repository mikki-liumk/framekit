import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store';
import Grid from './Grid';
import Inspector from './Inspector';

function fmt(sec: number) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function Timeline() {
  const frames = useStore((s) => s.frames);
  const activeId = useStore((s) => s.activeId);
  const setActive = useStore((s) => s.setActive);
  const toggleSelect = useStore((s) => s.toggleSelect);

  const ordered = useMemo(() => [...frames].sort((a, b) => a.time - b.time), [frames]);

  return (
    <div className="timeline">
      <div className="timeline-strip">
        {ordered.map((f) => (
          <button
            key={f.id}
            className={`tl ${f.selected ? 'on' : ''} ${f.id === activeId ? 'cur' : ''}`}
            onClick={() => setActive(f.id)}
            onDoubleClick={() => toggleSelect(f.id)}
            title={`${fmt(f.time)} · 双击加入/取消`}
          >
            <img src={f.thumb} alt="" />
          </button>
        ))}
      </div>
    </div>
  );
}

/** 底部常驻的已选胶片条：点缩略图跳到网格里对应那张 */
function Filmstrip() {
  const frames = useStore((s) => s.frames);
  const activeId = useStore((s) => s.activeId);
  const setActive = useStore((s) => s.setActive);
  const setFilter = useStore((s) => s.setFilter);
  const selected = useMemo(
    () => frames.filter((f) => f.selected && !f.excluded).sort((a, b) => a.time - b.time),
    [frames],
  );
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('fk-film-collapsed') === '1');
  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    localStorage.setItem('fk-film-collapsed', next ? '1' : '0');
  };
  if (selected.length === 0) return null;
  const jump = (id: number) => {
    setActive(id);
    const el = document.querySelector(`.card[data-fid="${id}"]`);
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
  return (
    <div className={`filmstrip ${collapsed ? 'collapsed' : ''}`}>
      <div className="filmstrip-head">
        <b>已选 {selected.length} 张</b>
        <span className="filmstrip-tools">
          <button className="link" onClick={() => setFilter('kept')}>
            只看已选
          </button>
          <button className="link" onClick={toggle}>
            {collapsed ? '展开' : '收起'}
          </button>
        </span>
      </div>
      {!collapsed && (
      <div className="filmstrip-track">
        {selected.map((f, i) => (
          <button
            key={f.id}
            className={`film ${f.id === activeId ? 'cur' : ''}`}
            onClick={() => jump(f.id)}
            title={`#${String(i + 1).padStart(2, '0')} · ${fmt(f.time)} · 跳到这张`}
          >
            <img src={f.thumb} alt="" />
            <span>{String(i + 1).padStart(2, '0')}</span>
          </button>
        ))}
      </div>
      )}
    </div>
  );
}

export default function Workbench() {
  const frames = useStore((s) => s.frames);
  const info = useStore((s) => s.info);
  const target = useStore((s) => s.target);
  const filter = useStore((s) => s.filter);
  const sorting = useStore((s) => s.sorting);
  const setFilter = useStore((s) => s.setFilter);
  const setSorting = useStore((s) => s.setSorting);
  const adoptAll = useStore((s) => s.adoptAll);
  const clearSelection = useStore((s) => s.clearSelection);

  const [rightOpen, setRightOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<'frame' | 'style' | 'export'>('frame');
  const exporting = useStore((s) => s.exporting);
  const runExport = useStore((s) => s.runExport);
  const goTab = (t: 'frame' | 'style' | 'export') => {
    setMobileTab(t);
    if (t === 'frame') {
      setRightOpen(false);
      // 手机上左栏是视频，抽帧 tab 直接跳到中间的选帧区
      const center = document.querySelector('.panel.center');
      if (center) center.scrollIntoView({ behavior: 'smooth', block: 'start' });
      else window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      setRightOpen(true);
    }
  };
  // 手机抽屉打开时锁住背景滚动
  useEffect(() => {
    if (!rightOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [rightOpen]);
  const selected = frames.filter((f) => f.selected && !f.excluded).length;
  const filtered = frames.filter((f) => f.tier === 'filtered').length;

  const tabs: { id: typeof filter; label: string; count?: number }[] = [
    { id: 'all', label: '全部', count: frames.length },
    { id: 'pick', label: '推荐', count: frames.filter((f) => f.tier === 'pick').length },
    { id: 'kept', label: '已选', count: selected },
    { id: 'unselected', label: '未选', count: frames.length - selected },
  ];

  const pct = target > 0 ? Math.min(100, Math.round((selected / target) * 100)) : 0;

  return (
    <div className="workbench">
      <div className={`work-strip ${selected === target ? 'done' : ''}`}>
        <div className="work-progress" title={`已选 ${selected} 张，目标 ${target} 张`}>
          <div style={{ width: `${pct}%` }} />
        </div>
        <span className="work-goal">
          已选 <b>{selected}</b> / {target} 张
          <em>{selected < target ? `还差 ${target - selected} 张` : selected === target ? '够了，可以导出' : `多了 ${selected - target} 张`}</em>
        </span>
        <button className="btn ghost small only-mobile" onClick={() => useStore.setState({ stage: 'settings' })}>
          抽法
        </button>
      </div>

      <aside className="panel left">
        {info && <video className="preview" src={info.url} controls muted playsInline />}
        <div className="stat-row">
          <div className="stat">
            <span className="stat-k">时长</span>
            <span className="stat-v">{info ? fmt(info.duration) : '—'}</span>
          </div>
          <div className="stat">
            <span className="stat-k">帧数</span>
            <span className="stat-v">{frames.length}</span>
          </div>
          <div className="stat">
            <span className="stat-k">已过滤</span>
            <span className="stat-v">{filtered}</span>
          </div>
        </div>
        <div className="hint-box">
          <b>快捷键</b>
          <span>← → 移动　空格 选中　X 排除</span>
          <span>时间轴双击可加入或取消</span>
        </div>
        <button className="btn ghost small" onClick={() => useStore.setState({ stage: 'settings' })}>
          换一种抽法
        </button>
      </aside>

      <section className="panel center">
        <Timeline />
        {(() => {
          const picks = frames.filter((f) => f.tier === 'pick').length;
          if (!(picks > 0 && picks < target)) return null;
          const fill = () => {
            const chosen = new Set(frames.filter((f) => f.selected && !f.excluded).map((f) => f.id));
            const need = target - chosen.size;
            if (need <= 0) return;
            const extra = frames
              .filter((f) => !f.selected && !f.excluded)
              .sort((a, b) => b.score - a.score)
              .slice(0, need);
            for (const f of extra) chosen.add(f.id);
            useStore.setState({ frames: frames.map((f) => (chosen.has(f.id) ? { ...f, selected: true } : f)) });
          };
          return (
            <p className="muted small">
              画面差异够大的只有 {picks} 张，推荐已按「不重复优先」给满；其余帧几乎相同，可在「全部」里自选，
              <button className="link" onClick={fill}>
                仍要凑满 {target} 张
              </button>
              。
            </p>
          );
        })()}
        <div className="toolbar">
          <div className="tabs">
            {tabs.map((t) => (
              <button key={t.id} className={`tab ${filter === t.id ? 'on' : ''}`} onClick={() => setFilter(t.id)}>
                {t.label}
                <span className="tab-count">{t.count}</span>
              </button>
            ))}
          </div>
          <div className="toolbar-right">
            <button className="btn ghost small" onClick={adoptAll}>
              采纳全部推荐
            </button>
            <button className="btn ghost small" onClick={clearSelection}>
              清空
            </button>
            <button
              className={`btn ghost small ${sorting === 'score' ? 'on' : ''}`}
              onClick={() => setSorting(sorting === 'score' ? 'time' : 'score')}
            >
              {sorting === 'score' ? '按分数' : '按时间'}
            </button>
            <span className={`counter ${selected === target ? 'ok' : ''}`}>
              已选 <b>{selected}</b> / {target}
            </span>
          </div>
        </div>
        <Grid />
        <Filmstrip />
      </section>

      <aside className={`panel right ${rightOpen ? 'open' : ''}`}>
        <button
          className="right-close btn ghost small"
          onClick={() => {
            setRightOpen(false);
            setMobileTab('frame');
          }}
        >
          收起加工面板
        </button>
        <Inspector focus={rightOpen && mobileTab !== 'frame' ? mobileTab : null} />
      </aside>
      {rightOpen && <div className="right-scrim" onClick={() => setRightOpen(false)} />}
      <nav className="mobile-tabs">
        <button className={mobileTab === 'frame' ? 'on' : ''} onClick={() => goTab('frame')}>
          抽帧
        </button>
        <button className={mobileTab === 'style' && rightOpen ? 'on' : ''} onClick={() => goTab('style')}>
          加工
        </button>
        <button className={mobileTab === 'export' && rightOpen ? 'on' : ''} onClick={() => goTab('export')}>
          导出
        </button>
        <button
          className="btn primary mobile-export"
          disabled={selected === 0 || exporting}
          onClick={() => void runExport()}
        >
          {exporting ? '打包中…' : `导出 ${selected} 张`}
        </button>
      </nav>
    </div>
  );
}
