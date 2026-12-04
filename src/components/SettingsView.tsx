import { useStore } from '../store';
import type { Strategy } from '../core/types';

const STRATEGIES: { id: Strategy; label: string; hint: string }[] = [
  { id: 'interval', label: '等间隔', hint: '整段视频均匀取若干张，最快' },
  { id: 'scene', label: '场景切换', hint: '按画面突变抽，一个镜头留一张' },
  { id: 'range', label: '指定区间', hint: '只抽某一段，适合精挑' },
  { id: 'dense', label: '逐帧', hint: '密集采样，用来找那一瞬间' },
];

function fmt(sec: number) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export default function SettingsView() {
  const info = useStore((s) => s.info);
  const extract = useStore((s) => s.extract);
  const patch = useStore((s) => s.patchExtract);
  const start = useStore((s) => s.startExtract);
  const reset = useStore((s) => s.reset);

  if (!info) return null;
  const duration = info.duration;

  const estimate =
    extract.strategy === 'interval'
      ? extract.count
      : extract.strategy === 'scene'
        ? null
        : Math.max(1, Math.round((extract.strategy === 'range' ? extract.end - extract.start : duration) * extract.fps));

  return (
    <div className="settings">
      <div className="settings-left">
        <video className="preview" src={info.url} controls muted playsInline />
        <div className="stat-row">
          <div className="stat">
            <span className="stat-k">时长</span>
            <span className="stat-v">{fmt(duration)}</span>
          </div>
          <div className="stat">
            <span className="stat-k">分辨率</span>
            <span className="stat-v">
              {info.width}×{info.height}
            </span>
          </div>
          <div className="stat">
            <span className="stat-k">大小</span>
            <span className="stat-v">{(info.width * info.height / 1e6).toFixed(1)} MP</span>
          </div>
        </div>
        <button className="btn ghost small" onClick={reset}>
          换一个视频
        </button>
      </div>

      <div className="settings-right">
        <h2>怎么抽？</h2>
        <div className="strategy-grid">
          {STRATEGIES.map((s) => (
            <button
              key={s.id}
              className={`strategy ${extract.strategy === s.id ? 'on' : ''}`}
              onClick={() => patch({ strategy: s.id })}
            >
              <span className="strategy-label">{s.label}</span>
              <span className="strategy-hint">{s.hint}</span>
            </button>
          ))}
        </div>

        <div className="param-box">
          {extract.strategy === 'interval' && (
            <label className="field">
              <span>一共抽多少张</span>
              <input
                type="range"
                min={12}
                max={240}
                step={4}
                value={extract.count}
                onChange={(e) => patch({ count: Number(e.target.value) })}
              />
              <b>{extract.count} 张</b>
            </label>
          )}

          {extract.strategy === 'scene' && (
            <label className="field">
              <span>切换灵敏度</span>
              <input
                type="range"
                min={6}
                max={45}
                value={Math.round(extract.sceneThreshold * 100)}
                onChange={(e) => patch({ sceneThreshold: Number(e.target.value) / 100 })}
              />
              <b>{Math.round(extract.sceneThreshold * 100)}</b>
            </label>
          )}

          {extract.strategy === 'range' && (
            <>
              <div className="field-row">
                <label className="field">
                  <span>起点（秒）</span>
                  <input
                    type="number"
                    min={0}
                    max={duration}
                    step={0.5}
                    value={extract.start}
                    onChange={(e) => patch({ start: Number(e.target.value) })}
                  />
                </label>
                <label className="field">
                  <span>终点（秒）</span>
                  <input
                    type="number"
                    min={0}
                    max={duration}
                    step={0.5}
                    value={extract.end}
                    onChange={(e) => patch({ end: Number(e.target.value) })}
                  />
                </label>
              </div>
              <label className="field">
                <span>每秒抽几帧</span>
                <input
                  type="range"
                  min={0.5}
                  max={10}
                  step={0.5}
                  value={extract.fps}
                  onChange={(e) => patch({ fps: Number(e.target.value) })}
                />
                <b>{extract.fps} fps</b>
              </label>
            </>
          )}

          {extract.strategy === 'dense' && (
            <label className="field">
              <span>每秒抽几帧</span>
              <input
                type="range"
                min={1}
                max={8}
                step={0.5}
                value={extract.fps}
                onChange={(e) => patch({ fps: Number(e.target.value) })}
              />
              <b>{extract.fps} fps</b>
            </label>
          )}
        </div>

        <div className="estimate">
          预计 <b>{estimate ?? '自动'}</b> 帧
          {estimate && estimate > 160 && <span className="warn">偏多，分析会慢一些</span>}
        </div>

        <button className="btn primary wide" onClick={() => void start()}>
          开始抽帧
        </button>
      </div>
    </div>
  );
}
