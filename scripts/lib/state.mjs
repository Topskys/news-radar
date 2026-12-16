import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const STATE_PATH = path.resolve(process.cwd(), 'data/seen.json');
const MAX_SEEN = 5000;
const MAX_PENDING = 100;

/** 读取已读集合与待推送队列；文件不存在或损坏时视为首次运行。 */
export async function readState() {
  try {
    const raw = await readFile(STATE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.seen)) throw new Error('invalid seen field');
    return {
      seen: new Set(parsed.seen),
      pending: Array.isArray(parsed.pending) ? parsed.pending : [],
      lastPushAt: parsed.lastPushAt || null,
      lastRunAt: parsed.lastRunAt || null,
      firstRun: false,
    };
  } catch (error) {
    console.warn(`  state: reset (${error instanceof Error ? error.message : String(error)})`);
    return {
      seen: new Set(),
      pending: [],
      lastPushAt: null,
      lastRunAt: null,
      firstRun: true,
    };
  }
}

/** 持久化已读集合、待推送队列与上次推送时间。 */
export async function writeState(seen, lastRunAt, { pending = [], lastPushAt = null } = {}) {
  await mkdir(path.dirname(STATE_PATH), { recursive: true });
  const list = [...seen].slice(-MAX_SEEN);
  await writeFile(
    STATE_PATH,
    `${JSON.stringify(
      {
        seen: list,
        lastRunAt,
        lastPushAt,
        pending: pending.slice(-MAX_PENDING),
      },
      null,
      2,
    )}\n`,
  );
  return list.length;
}
