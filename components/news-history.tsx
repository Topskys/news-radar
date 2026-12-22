'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getCategoryDotClass } from '@/lib/category-color';
import {
  formatHistoryDate,
  formatRelativeTime,
  formatTime,
  type HistoryEntry,
  type NewsItem,
} from '@/lib/news-data';
import { useNow } from '@/lib/use-now';

export function NewsHistoryDialog({
  open,
  onClose,
  entries,
  onOpen,
  onRemove,
  onClear,
}: {
  open: boolean;
  onClose: () => void;
  entries: HistoryEntry[];
  onOpen: (item: NewsItem) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
}) {
  const nowMs = useNow();
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [closing, setClosing] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  const closeTimerRef = useRef<number | null>(null);
  const closingRef = useRef(closing);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    closingRef.current = closing;
  }, [closing]);

  useEffect(() => {
    if (!confirmingClear) return;
    const timer = window.setTimeout(() => setConfirmingClear(false), 3000);
    return () => window.clearTimeout(timer);
  }, [confirmingClear]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  const handleClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setConfirmingClear(false);
    setClosing(true);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      closingRef.current = false;
      setClosing(false);
      onCloseRef.current();
    }, 160);
  }, []);

  useEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;
    const previousActive = document.activeElement as HTMLElement | null;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        handleClose();
        return;
      }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
      previousActive?.focus();
    };
  }, [open, handleClose]);

  const now = new Date();
  const grouped = new Map<string, HistoryEntry[]>();
  for (const entry of entries) {
    const label = formatHistoryDate(entry.readAt, now);
    const list = grouped.get(label);
    if (list) list.push(entry);
    else grouped.set(label, [entry]);
  }
  const groups = [...grouped.entries()].map(([label, items]) => ({ label, items }));

  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-6">
      <div
        className="history-dialog-overlay absolute inset-0 bg-black/45 backdrop-blur-[2px]"
        data-state={closing ? 'closing' : 'open'}
        onClick={handleClose}
        aria-hidden="true"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="history-dialog-title"
        data-state={closing ? 'closing' : 'open'}
        className="history-dialog-panel relative flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-fd-border bg-fd-background/80 shadow-2xl backdrop-blur-lg"
      >
        <header className="flex items-start justify-between gap-3 border-b border-fd-border px-4 py-3.5 sm:px-5">
          <div className="min-w-0">
            <h2 id="history-dialog-title" className="text-base font-semibold">
              阅读历史
            </h2>
            <p className="mt-0.5 text-xs text-fd-muted-foreground">
              共 {entries.length} 篇 · 记录保存在当前浏览器，点击文章标题时自动记录
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={handleClose}
            aria-label="关闭阅读历史"
            title="关闭"
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg text-fd-muted-foreground transition-colors hover:bg-fd-secondary hover:text-fd-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fd-primary/40"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              className="size-4"
              aria-hidden="true"
            >
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </header>

        {entries.length > 0 && (
          <div className="flex items-center justify-between gap-3 border-b border-fd-border/70 px-4 py-2 sm:px-5">
            <span className="text-xs text-fd-muted-foreground">按阅读时间倒序</span>
            <button
              type="button"
              onClick={() => {
                if (confirmingClear) {
                  onClear();
                  setConfirmingClear(false);
                } else {
                  setConfirmingClear(true);
                }
              }}
              className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fd-primary/40 ${
                confirmingClear
                  ? 'border-red-500/50 bg-red-500/10 text-red-500'
                  : 'border-fd-border text-fd-muted-foreground hover:border-red-500/40 hover:text-red-500'
              }`}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="size-3.5"
                aria-hidden="true"
              >
                <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v5M14 11v5" />
              </svg>
              {confirmingClear ? '确认清空？' : '清空阅读历史'}
            </button>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          {entries.length === 0 ? (
            <div className="rounded-xl border border-dashed border-fd-border bg-fd-card p-8 text-center">
              <p className="text-sm text-fd-muted-foreground">
                还没有阅读记录，在资讯列表中点击文章标题后会自动出现在这里。
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              {groups.map((group) => (
                <div key={group.label}>
                  <h3 className="mb-2 text-xs font-medium text-fd-muted-foreground">
                    {group.label}
                  </h3>
                  <div className="flex flex-col gap-3">
                    {group.items.map((entry) => (
                      <article
                        key={entry.item.id}
                        className="group flex items-start gap-3 rounded-xl border border-fd-border bg-fd-card px-3.5 py-3 transition-colors hover:border-fd-primary/30 hover:bg-fd-secondary/30 sm:px-4"
                      >
                        <div className="min-w-0 flex-1">
                          <a
                            href={entry.item.link}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => onOpen(entry.item)}
                            className="line-clamp-2 text-sm font-medium leading-snug break-words [overflow-wrap:anywhere] hover:underline"
                          >
                            {entry.item.title}
                          </a>
                          <div className="mt-1.5 flex min-w-0 items-center gap-1.5 text-xs text-fd-muted-foreground">
                            <span
                              className="flex min-w-0 items-center gap-1.5"
                              title={`${entry.item.category} · ${entry.item.sourceName}`}
                            >
                              <span
                                className={`size-1.5 shrink-0 rounded-full ${getCategoryDotClass(entry.item.category)}`}
                                aria-hidden="true"
                              />
                              <span className="min-w-0 truncate">{entry.item.sourceName}</span>
                            </span>
                            <span aria-hidden="true">·</span>
                            <span
                              className="shrink-0 whitespace-nowrap"
                              title={formatTime(entry.readAt)}
                            >
                              阅读于 {formatRelativeTime(entry.readAt, nowMs)}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onRemove(entry.item.id)}
                          aria-label={`从阅读历史移除：${entry.item.title}`}
                          title="从阅读历史移除"
                          className="-mr-1 inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-fd-muted-foreground transition-colors hover:bg-fd-secondary hover:text-red-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fd-primary/40"
                        >
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className="size-3.5"
                            aria-hidden="true"
                          >
                            <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v5M14 11v5" />
                          </svg>
                        </button>
                      </article>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
