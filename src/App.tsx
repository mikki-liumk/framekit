import { useEffect } from 'react';
import { useStore } from './store';
import ImportView from './components/ImportView';
import SettingsView from './components/SettingsView';
import Workbench from './components/Workbench';

function Header() {
  const info = useStore((s) => s.info);
  const reset = useStore((s) => s.reset);
  const stage = useStore((s) => s.stage);

  return (
    <header className="header">
      <div className="brand">
        <svg viewBox="0 0 32 32" className="brand-mark" aria-hidden>
          <rect width="32" height="32" rx="8" fill="#E8A33D" />
          <path d="M12 9.5v13l10.5-6.5z" fill="#14120E" />
        </svg>
        <div>
          <div className="brand-name">抽帧台</div>
          <div className="brand-sub">视频 → 表情包，全程不出本机</div>
        </div>
      </div>
      <div className="header-right">
        {info && <span className="file-chip" title={info.fileName}>{info.fileName}</span>}
        {stage !== 'import' && (
          <button className="btn ghost" onClick={reset}>
            换一个视频
          </button>
        )}
      </div>
    </header>
  );
}

function ProgressOverlay() {
  const progress = useStore((s) => s.progress);
  const exporting = useStore((s) => s.exporting);
  const stage = useStore((s) => s.stage);
  const cancel = useStore((s) => s.cancelExtract);

  if (!progress) return null;
  const pct = progress.total > 0 ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : 0;
  const extracting = stage === 'settings' || (!exporting && stage !== 'work');

  return (
    <div className="overlay">
      <div className="overlay-card">
        <div className="overlay-label">{progress.label}</div>
        <div className="bar">
          <div className="bar-fill" style={{ width: `${pct}%` }} />
        </div>
        <div className="overlay-meta">
          <span>{pct}%</span>
          <span>
            {progress.done} / {progress.total}
          </span>
        </div>
        {extracting && (
          <button className="btn ghost small" onClick={cancel}>
            停止
          </button>
        )}
      </div>
    </div>
  );
}

export default function App() {
  const stage = useStore((s) => s.stage);
  const error = useStore((s) => s.error);

  useEffect(() => {
    document.title = '抽帧台 · 视频转表情包';
  }, []);

  return (
    <div className="app">
      <Header />
      {error && (
        <div className="error-bar">
          <span>{error}</span>
          <button className="error-close" aria-label="关闭提示" onClick={() => useStore.setState({ error: null })}>
            ✕
          </button>
        </div>
      )}
      <main className="main">
        {stage === 'import' && <ImportView />}
        {stage === 'settings' && <SettingsView />}
        {stage === 'work' && <Workbench />}
      </main>
      <ProgressOverlay />
    </div>
  );
}
