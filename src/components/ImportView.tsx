import { useRef, useState } from 'react';
import { useStore } from '../store';

export default function ImportView() {
  const importFile = useStore((s) => s.importFile);
  const loading = useStore((s) => s.loading);
  const saved = useStore((s) => s.saved);
  const resumeSaved = useStore((s) => s.resumeSaved);
  const discardSaved = useStore((s) => s.discardSaved);
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  const handleFiles = (files: FileList | null) => {
    const file = files?.[0];
    if (file) void importFile(file);
  };

  return (
    <div className="import-wrap">
      {saved && saved.frames.length > 0 && (
        <div className="resume">
          <div className="resume-text">
            <b>上次没做完</b>
            <span>
              {saved.fileName || '未命名视频'} · {saved.frames.length} 帧 ·{' '}
              {new Date(saved.savedAt).toLocaleString('zh-CN', { hour12: false })}
            </span>
          </div>
          <div className="resume-actions">
            <button className="btn primary small" onClick={() => void resumeSaved()}>
              接着做
            </button>
            <button className="btn ghost small" onClick={() => void discardSaved()}>
              丢弃
            </button>
          </div>
        </div>
      )}
      <div
        className={`dropzone ${over ? 'over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          handleFiles(e.dataTransfer.files);
        }}
        onClick={() => inputRef.current?.click()}
      >
        <div className="dropzone-icon">
          <svg viewBox="0 0 48 48" width="46" height="46" aria-hidden>
            <rect x="5" y="10" width="38" height="28" rx="4" stroke="currentColor" strokeWidth="2" fill="none" />
            <path d="M20 19l10 5.5L20 30z" fill="currentColor" />
            <path d="M12 16v-3h6M36 16v-3h-6" stroke="currentColor" strokeWidth="2" fill="none" />
          </svg>
        </div>
        <h1>{loading ? '正在读取视频…' : '把视频拖进来'}</h1>
        <p className="muted">或点击选择文件。视频只在浏览器里解码，不会上传到任何服务器。</p>
        <button className="btn primary" type="button">
          选择视频
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="video/*"
          hidden
          onChange={(e) => handleFiles(e.target.files)}
        />
      </div>

      <div className="tips">
        <div className="tip">
          <span className="tip-num">01</span>
          <p>抽帧后自动打分，标出值得留用的画面和理由</p>
        </div>
        <div className="tip">
          <span className="tip-num">02</span>
          <p>推荐只是起点，可以随时取消或补选任意一帧</p>
        </div>
        <div className="tip">
          <span className="tip-num">03</span>
          <p>一键导出符合微信或抖音规范的整套素材包</p>
        </div>
      </div>
    </div>
  );
}
