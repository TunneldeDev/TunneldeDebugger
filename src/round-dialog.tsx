import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import { localize } from "./i18n";
import type { RoundResetResult, RoundSummary } from "../shared/round";
const draftPrefix = "tunnelde:acceptance:";
function clearDrafts() {
  const keys: string[] = [];
  for (let index = 0; index < localStorage.length; index++) {
    const key = localStorage.key(index);
    if (key?.startsWith(draftPrefix)) keys.push(key);
  }
  for (const key of keys) localStorage.removeItem(key);
}
export function RoundDialog({
  locale,
  onClose,
  onReset,
}: {
  locale: "zh-CN" | "en-US";
  onClose: () => void;
  onReset: () => Promise<unknown>;
}) {
  const zh = locale === "zh-CN";
  const dialog = useRef<HTMLDialogElement>(null);
  const [summary, setSummary] = useState<RoundSummary>();
  const [archive, setArchive] = useState(true);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<RoundResetResult>();
  const [error, setError] = useState("");
  useEffect(() => {
    dialog.current?.showModal();
    void api<RoundSummary>("round")
      .then(setSummary)
      .catch((cause) => setError(String(cause)));
  }, []);
  const reset = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await api<RoundResetResult>("round/reset", { archive });
      clearDrafts();
      setDone(result);
      await onReset();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };
  const counts = summary
    ? [
        zh
          ? `验收记录 ${summary.records} 条 · 回收站 ${summary.trashed} 条`
          : `${summary.records} records · ${summary.trashed} in trash`,
        zh ? `截图 ${summary.screenshots} 张` : `${summary.screenshots} images`,
        zh ? `运行记录 ${summary.runs} 次` : `${summary.runs} test runs`,
        zh ? `导出报告 ${summary.exports} 份` : `${summary.exports} exports`,
        zh
          ? `已有归档 ${summary.archives.length} 份`
          : `${summary.archives.length} archives`,
      ]
    : [];
  return localize(
    <dialog
      ref={dialog}
      className="project-dialog round-dialog"
      aria-label="开始新一轮"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <header>
        <strong>开始新一轮</strong>
        <button
          className="action"
          aria-label="关闭新一轮"
          disabled={busy}
          onClick={onClose}
        >
          ×
        </button>
      </header>
      <div className="project-fields">
        {done ? (
          <>
            <p role="status" className="form-success">
              {zh
                ? "已开始新一轮，本轮记录与数据已清空。"
                : "New round started; records and data from this round are cleared."}
            </p>
            {done.archivedTo ? (
              <>
                <p>本轮数据已归档，可在归档目录中按需恢复：</p>
                <input
                  aria-label="归档路径"
                  readOnly
                  value={done.archivedTo}
                  onFocus={(event) => event.currentTarget.select()}
                />
              </>
            ) : (
              <p>本轮数据已直接删除，没有保留副本。</p>
            )}
            <p>
              {zh
                ? `项目配置、构建缓存和已有归档不受影响。数据目录：${done.summary.dataDirectory}`
                : `Project settings, build caches and existing archives are untouched. Data directory: ${done.summary.dataDirectory}`}
            </p>
          </>
        ) : (
          <>
            <p>清空本轮的验收记录、截图、运行历史、导出报告和原生实例数据，未保存的草稿也会清除。项目配置、构建缓存与已归档数据保留。</p>
            {summary ? (
              <ul className="round-summary">
                {counts.map((label) => (
                  <li key={label}>{label}</li>
                ))}
              </ul>
            ) : (
              <p>正在读取本轮数据…</p>
            )}
            <label className="round-archive">
              <input
                type="checkbox"
                aria-label="归档本轮数据"
                checked={archive}
                disabled={busy}
                onChange={(event) => setArchive(event.target.checked)}
              />
              先归档到 archives/（可手动恢复）
            </label>
            <p>需要先停止桌面实例与测试；运行中的任务会被拒绝。回收站中的记录同样清除。</p>
          </>
        )}
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
      </div>
      <footer>
        {done ? (
          <button className="action primary" onClick={onClose}>
            关闭
          </button>
        ) : (
          <>
            <button className="action" disabled={busy} onClick={onClose}>
              取消
            </button>
            <button
              className="action primary"
              disabled={busy || !summary}
              onClick={() => void reset()}
            >
              {busy ? "处理中…" : archive ? "归档并清空" : "直接删除"}
            </button>
          </>
        )}
      </footer>
    </dialog>,
    locale,
  );
}
