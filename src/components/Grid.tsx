import { memo, useEffect, useMemo } from 'react';
import { useStore } from '../store';
import type { Frame } from '../core/types';

function fmt(sec: number) {
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(1).padStart(4, '0');
  return `${m}:${s}`;
}

const Card = memo(function Card({ frame, active, single, onSelect, onActive, onExclude, onClearLook }: {
  frame: Frame;
  active: boolean;
  /** 这张单独调过画风或文字 */
  single: boolean;
  onSelect: (id: number) => void;
  onActive: (id: number) => void;
  onExclude: (id: number) => void;
  onClearLook: (id: number) => void;
}) {
  return (
    <div
      className={`card ${frame.selected ? 'sel' : ''} ${frame.excluded ? 'out' : ''} ${active ? 'active' : ''} tier-${frame.tier}`}
      data-fid={frame.id}
      role="button"
      tabIndex={0}
      aria-pressed={frame.selected}
      aria-label={`${fmt(frame.time)} 的画面，${frame.score} 分，${frame.selected ? '已选' : '未选'}`}
      onClick={() => {
        onActive(frame.id);
        if (active) onSelect(frame.id);
      }}
      onFocus={() => onActive(frame.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(frame.id);
        } else if (e.key === 'x' || e.key === 'X') {
          e.preventDefault();
          onExclude(frame.id);
        }
      }}
      title={`${fmt(frame.time)} · ${frame.score} 分 · 再点一次加入/取消`}
    >
      <img src={frame.thumb} alt={`${fmt(frame.time)} 的画面`} loading="lazy" />
      <div className="card-top">
        <span className="score">{frame.score}</span>
        {frame.tier === 'pick' && <span className="tag">推荐</span>}
        {single && (
          <button
            className="tag single"
            title="这张有单独设置，点一下清除，回到全局"
            onClick={(e) => {
              e.stopPropagation();
              onClearLook(frame.id);
            }}
          >
            单帧
          </button>
        )}
      </div>
      <div className="card-bottom">
        <span className="tc">{fmt(frame.time)}</span>
        <span className="card-actions">
          <button
            className={`check ${frame.selected ? 'on' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              onActive(frame.id);
              onSelect(frame.id);
            }}
            title="加入 / 取消"
          >
            ✓
          </button>
          <button
            className={`skip ${frame.excluded ? 'on' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              onExclude(frame.id);
            }}
            title="排除 / 恢复"
          >
            ⊘
          </button>
        </span>
      </div>
      {frame.reasons.length > 0 && (
        <div className="reasons">
          {frame.reasons.slice(0, 2).map((r) => (
            <span key={r} className="reason">
              {r}
            </span>
          ))}
        </div>
      )}
    </div>
  );
});

export default function Grid() {
  const frames = useStore((s) => s.frames);
  const filter = useStore((s) => s.filter);
  const sorting = useStore((s) => s.sorting);
  const activeId = useStore((s) => s.activeId);
  const setActive = useStore((s) => s.setActive);
  const toggleSelect = useStore((s) => s.toggleSelect);
  const toggleExclude = useStore((s) => s.toggleExclude);
  const looks = useStore((s) => s.looks);
  const texts = useStore((s) => s.texts);
  const clearFrameLooks = useStore((s) => s.clearFrameLooks);
  const setFrameText = useStore((s) => s.setFrameText);
  const clearLook = (id: number) => {
    clearFrameLooks([id]);
    setFrameText(id, '');
  };

  const list = useMemo(() => {
    let out = frames;
    if (filter === 'pick') out = out.filter((f) => f.tier === 'pick');
    else if (filter === 'unselected') out = out.filter((f) => !f.selected);
    else if (filter === 'kept') out = out.filter((f) => f.selected);
    return [...out].sort((a, b) => (sorting === 'score' ? b.score - a.score : a.time - b.time));
  }, [frames, filter, sorting]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      // 整套预览弹层打开时，方向键留给弹层自己用
      if (document.body.classList.contains('modal-open')) return;
      if (list.length === 0) return;
      const idx = list.findIndex((f) => f.id === activeId);
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        setActive(list[Math.min(list.length - 1, idx + 1)].id);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        setActive(list[Math.max(0, idx - 1)].id);
      } else if (e.key === ' ' && idx >= 0) {
        e.preventDefault();
        toggleSelect(list[idx].id);
      } else if ((e.key === 'x' || e.key === 'X') && idx >= 0) {
        e.preventDefault();
        toggleExclude(list[idx].id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [list, activeId, setActive, toggleSelect, toggleExclude]);

  return (
    <div className="grid">
      {list.map((f) => (
        <Card
          key={f.id}
          frame={f}
          active={f.id === activeId}
          single={Boolean(looks[f.id] || texts[f.id])}
          onSelect={toggleSelect}
          onActive={setActive}
          onExclude={toggleExclude}
          onClearLook={clearLook}
        />
      ))}
      {list.length === 0 && <div className="empty">这个筛选下没有帧</div>}
    </div>
  );
}
