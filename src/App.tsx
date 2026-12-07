import { useEffect, useState } from 'react';
import { useStore } from './store';
import { isStandalone } from './core/pwa';
import ImportView from './components/ImportView';
import SettingsView from './components/SettingsView';
import Workbench from './components/Workbench';

function Header() {
  const info = useStore((s) => s.info);
  const reset = useStore((s) => s.reset);
  const stage = useStore((s) => s.stage);
  const frames = useStore((s) => s.frames);
  const [confirmBack, setConfirmBack] = useState(false);

  const goHome = () => {
    // 已抽的帧会留在首页「上次没做完」里，回首页不丢
    if (frames.length > 0) setConfirmBack(true);
    else reset();
  };

  return (
    <header className="header">
      <div className="brand">
        <svg viewBox="0 0 32 32" className="brand-mark" aria-hidden>
          <rect width="32" height="32" rx="8" fill="#E8A33D" />
          <path d="M12 9.5v13l10.5-6.5z" fill="#14120E" />
        </svg>
        <div>
          <div className="brand-name">抽个表情</div>
          <div className="brand-sub">视频 → 表情包，全程不出本机</div>
        </div>
      </div>
      <div className="header-right">
        {info && <span className="file-chip" title={info.fileName}>{info.fileName}</span>}
        {!isStandalone() && (
          <button className="btn ghost small hide-sm" onClick={() => window.dispatchEvent(new Event('fk-install-show'))}>
            安装到桌面
          </button>
        )}
        <button className="btn ghost small hide-sm" onClick={() => window.dispatchEvent(new Event('fk-help'))}>
          快捷键 ?
        </button>
        {stage !== 'import' && (
          <button className="btn ghost" onClick={goHome} title="回到首页，换一个视频">
            ← 换一个视频
          </button>
        )}
      </div>
      {confirmBack && (
        <div className="overlay" role="dialog" aria-label="回到首页确认">
          <div className="overlay-card confirm-card">
            <div className="overlay-label">回到首页，重新选一个视频？</div>
            <p className="confirm-text">
              已经抽好的 {frames.length} 帧、勾选的素材和文字调整会离开当前页面，但会存成「上次没做完」，在首页点「接着做」就能找回来。
            </p>
            <div className="confirm-actions">
              <button className="btn ghost" onClick={() => setConfirmBack(false)}>
                继续编辑
              </button>
              <button
                className="btn primary"
                onClick={() => {
                  setConfirmBack(false);
                  reset();
                }}
              >
                回到首页
              </button>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}

function ProgressOverlay() {
  const progress = useStore((s) => s.progress);
  const exporting = useStore((s) => s.exporting);
  const cancel = useStore((s) => s.cancelExtract);
  const cancelExport = useStore((s) => s.cancelExport);

  if (!progress) return null;
  const pct = progress.total > 0 ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : 0;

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
            {progress.etaSec && progress.etaSec >= 1 ? ` · 约剩 ${Math.ceil(progress.etaSec)} 秒` : ''}
          </span>
        </div>
        <button className="btn ghost small" onClick={() => (exporting ? cancelExport() : cancel())}>
          {exporting ? '停止导出' : '停止'}
        </button>
      </div>
    </div>
  );
}

function ShortcutHelp({ onClose }: { onClose: () => void }) {
  const rows: [string, string][] = [
    ['← → / ↑ ↓', '在网格里移动选中帧'],
    ['空格', '加入或取消当前帧'],
    ['Enter', '在卡片上加入或取消'],
    ['X', '排除或恢复当前帧'],
    ['Tab', '在卡片、胶片条、按钮间移动'],
    ['?', '打开或关闭这个面板'],
    ['Esc', '关闭弹层 / 这个面板'],
    ['双击时间轴缩略图', '加入或取消该帧'],
  ];
  return (
    <div className="sc-overlay" onClick={onClose} role="dialog" aria-modal="true" aria-label="快捷键">
      <div className="sc-card" onClick={(e) => e.stopPropagation()}>
        <h3>快捷键</h3>
        <div className="sc-list">
          {rows.map(([k, v]) => (
            <div key={k}>
              <span>{v}</span>
              <kbd>{k}</kbd>
            </div>
          ))}
        </div>
        <button className="btn ghost wide" onClick={onClose}>
          知道了
        </button>
      </div>
    </div>
  );
}

export default function App() {
  const stage = useStore((s) => s.stage);
  const error = useStore((s) => s.error);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    document.title = '抽个表情 · 视频转表情包';
    void useStore.getState().checkSaved();
  }, []);

  useEffect(() => {
    const open = () => setHelp(true);
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement)?.isContentEditable;
      if (e.key === '?' && !typing) {
        e.preventDefault();
        setHelp((v) => !v);
      } else if (e.key === 'Escape') {
        setHelp(false);
      }
    };
    window.addEventListener('fk-help', open);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('fk-help', open);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  return (
    <div className="app">
      <Header />
      {help && <ShortcutHelp onClose={() => setHelp(false)} />}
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
