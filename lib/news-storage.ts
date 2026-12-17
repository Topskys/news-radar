'use client';

import { useMemo, useSyncExternalStore } from 'react';
import type { HistoryEntry, NewsItem } from './news-data';

const FAVORITES_STORAGE_KEY = 'news-radar:favorites';
const FAVORITES_EVENT = 'news-radar:favorites-change';
const HISTORY_STORAGE_KEY = 'news-radar:reading-history';
const HISTORY_EVENT = 'news-radar:reading-history-change';
const MAX_HISTORY_ENTRIES = 300;

function subscribeFavorites(callback: () => void) {
  window.addEventListener('storage', callback);
  window.addEventListener(FAVORITES_EVENT, callback);
  return () => {
    window.removeEventListener('storage', callback);
    window.removeEventListener(FAVORITES_EVENT, callback);
  };
}

function getFavoritesSnapshot(): string {
  try {
    return window.localStorage.getItem(FAVORITES_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function getFavoritesServerSnapshot(): string {
  return '';
}

function parseFavoriteIds(raw: string): Set<string> {
  if (!raw) return new Set();
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((value): value is string => typeof value === 'string'));
  } catch {
    return new Set();
  }
}

export function useFavoriteIds(): Set<string> {
  const raw = useSyncExternalStore(
    subscribeFavorites,
    getFavoritesSnapshot,
    getFavoritesServerSnapshot,
  );
  return useMemo(() => parseFavoriteIds(raw), [raw]);
}

export function toggleFavorite(id: string) {
  const ids = parseFavoriteIds(getFavoritesSnapshot());
  if (ids.has(id)) ids.delete(id);
  else ids.add(id);
  try {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify([...ids]));
  } catch {
    // 无痕模式等场景下写入失败时忽略，仅影响持久化。
  }
  window.dispatchEvent(new Event(FAVORITES_EVENT));
}

let memoryHistory = '';
let historyStorageAvailable = true;

function readHistoryRaw(): string {
  if (!historyStorageAvailable) return memoryHistory;
  try {
    return window.localStorage.getItem(HISTORY_STORAGE_KEY) || '';
  } catch {
    historyStorageAvailable = false;
    return memoryHistory;
  }
}

function writeHistoryRaw(raw: string) {
  memoryHistory = raw;
  try {
    window.localStorage.setItem(HISTORY_STORAGE_KEY, raw);
    historyStorageAvailable = true;
  } catch {
    historyStorageAvailable = false;
  }
}

function subscribeHistory(callback: () => void) {
  window.addEventListener('storage', callback);
  window.addEventListener(HISTORY_EVENT, callback);
  return () => {
    window.removeEventListener('storage', callback);
    window.removeEventListener(HISTORY_EVENT, callback);
  };
}

function getHistorySnapshot(): string {
  return readHistoryRaw();
}

function getHistoryServerSnapshot(): string {
  return '';
}

function sanitizeItem(raw: unknown): NewsItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  if (typeof value.id !== 'string' || typeof value.title !== 'string') return null;
  if (typeof value.link !== 'string') return null;
  return {
    id: value.id,
    title: value.title,
    link: value.link,
    summary: typeof value.summary === 'string' ? value.summary : '',
    image: typeof value.image === 'string' ? value.image : '',
    sourceId: typeof value.sourceId === 'string' ? value.sourceId : '',
    sourceName: typeof value.sourceName === 'string' ? value.sourceName : '未知来源',
    lang: value.lang === 'en' ? 'en' : 'zh',
    category: typeof value.category === 'string' ? value.category : '未分类',
    publishedAt: typeof value.publishedAt === 'string' ? value.publishedAt : '',
    keywords: Array.isArray(value.keywords)
      ? value.keywords.filter((keyword): keyword is string => typeof keyword === 'string')
      : [],
  };
}

function parseHistory(raw: string): HistoryEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const entries: HistoryEntry[] = [];
    const seenIds = new Set<string>();
    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object') continue;
      const value = entry as Record<string, unknown>;
      if (typeof value.readAt !== 'string') continue;
      const item = sanitizeItem(value.item);
      if (!item || seenIds.has(item.id)) continue;
      seenIds.add(item.id);
      entries.push({ item, readAt: value.readAt });
    }
    return entries.sort((a, b) => Date.parse(b.readAt) - Date.parse(a.readAt));
  } catch {
    return [];
  }
}

export function useHistoryEntries(): HistoryEntry[] {
  const raw = useSyncExternalStore(subscribeHistory, getHistorySnapshot, getHistoryServerSnapshot);
  return useMemo(() => parseHistory(raw), [raw]);
}

export function recordRead(item: NewsItem) {
  const entries = parseHistory(readHistoryRaw());
  const next = [
    { item, readAt: new Date().toISOString() },
    ...entries.filter((entry) => entry.item.id !== item.id),
  ].slice(0, MAX_HISTORY_ENTRIES);
  writeHistoryRaw(JSON.stringify(next));
  window.dispatchEvent(new Event(HISTORY_EVENT));
}

export function removeHistoryEntry(id: string) {
  const entries = parseHistory(readHistoryRaw()).filter((entry) => entry.item.id !== id);
  writeHistoryRaw(JSON.stringify(entries));
  window.dispatchEvent(new Event(HISTORY_EVENT));
}

export function clearHistory() {
  writeHistoryRaw('[]');
  window.dispatchEvent(new Event(HISTORY_EVENT));
}
