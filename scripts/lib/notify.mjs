import path from 'node:path';
import nodemailer from 'nodemailer';
import { summarizeEmailSummaries } from './email-summary.mjs';

export const EMAIL_BRAND = 'News Radar Daily';
const EMAIL_SITE_URL = 'https://topskys.github.io/news-radar/';
const EMAIL_LOGO_URL = 'https://topskys.github.io/news-radar/icon.svg';
const SMTP_TIMEOUT_MS = 20_000;
const SMTP_MAX_ATTEMPTS = 3;
const SMTP_RETRY_DELAY_MS = 3_000;
const RETRYABLE_SMTP_CODES = new Set([
  'ETIMEDOUT',
  'ESOCKET',
  'ECONNECTION',
  'ECONNRESET',
  'ECONNREFUSED',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'ESTREAM',
  'EDNS',
]);

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function truncate(value, maxLength = 300) {
  const text = String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > maxLength ? `${text.slice(0, maxLength - 1)}…` : text;
}

/** 汇总错误的关键字段，避免只有空 message 时日志没有任何诊断信息。 */
export function describeError(error) {
  if (error === undefined || error === null) return '未知错误';
  if (typeof error === 'string') return truncate(error) || '未知错误';
  if (error instanceof Error) {
    const base = [error.name, error.message].filter(Boolean).join(': ') || 'Error';
    const parts = [base];
    for (const key of ['code', 'originalCode', 'command', 'responseCode', 'errno', 'syscall']) {
      const value = error[key];
      if (value !== undefined && value !== null && value !== '') {
        parts.push(`${key}=${truncate(value, 80)}`);
      }
    }
    if (error.response) parts.push(`response=${truncate(error.response)}`);
    if (error.cause) parts.push(`cause=${describeError(error.cause)}`);
    if (!error.message && error.stack) {
      parts.push(`stack=${truncate(error.stack)}`);
    }
    return truncate(parts.join(' | '), 600);
  }
  if (typeof error === 'object') {
    const parts = [];
    for (const key of [
      'name',
      'message',
      'code',
      'originalCode',
      'command',
      'responseCode',
      'errno',
      'syscall',
      'response',
    ]) {
      const value = error[key];
      if (value !== undefined && value !== null && value !== '') {
        parts.push(`${key}=${truncate(value, 120)}`);
      }
    }
    return parts.length ? truncate(parts.join(' | '), 600) : truncate(String(error)) || '未知错误';
  }
  return truncate(error) || '未知错误';
}

function isRetryableSmtpError(error) {
  if (!error || typeof error !== 'object') return false;
  const code = typeof error.code === 'string' ? error.code.toUpperCase() : '';
  if (RETRYABLE_SMTP_CODES.has(code)) return true;
  const responseCode = Number(error.responseCode);
  return Number.isFinite(responseCode) && responseCode >= 400 && responseCode < 500;
}

/** 转义 Telegram HTML / 邮件 HTML 中的用户可控内容。 */
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDate(iso) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ''
    : new Intl.DateTimeFormat('zh-CN', {
        timeZone: 'Asia/Shanghai',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      }).format(date);
}

export function formatToday(date = new Date()) {
  return new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai' }).format(date);
}

export function buildEmailSubject(today = formatToday()) {
  return `${EMAIL_BRAND} · ${today}`;
}

function buildPlainList(items) {
  return items
    .map((item, index) => {
      const meta = `${item.sourceName} · ${item.lang === 'zh' ? '中文' : '英文'} · ${formatDate(item.publishedAt)}`;
      return `${index + 1}. ${item.title}\n   ${meta}\n   ${item.link}`;
    })
    .join('\n\n');
}

export function buildEmailHtml({ items, summaries = [] }) {
  const listHtml = items
    .map((item, index) => {
      const summary = summaries[index] ?? item.summary ?? '';
      return `
        <li style="margin-bottom:16px">
          <strong><a href="${escapeHtml(item.link)}" style="color:#111827;text-decoration:none">${escapeHtml(item.title)}</a></strong>
          <div style="color:#6b7280;font-size:12px;margin-top:4px">
            ${escapeHtml(item.sourceName)} · ${item.lang === 'zh' ? '中文' : '英文'} · ${escapeHtml(formatDate(item.publishedAt))}
          </div>
          <div style="margin-top:4px;font-size:13px">${escapeHtml(summary)}</div>
        </li>`;
    })
    .join('');

  return `<div style="font-family:sans-serif;max-width:640px;margin:auto">
      <table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-bottom:18px">
        <tr>
          <td style="vertical-align:middle;padding-right:10px">
            <a href="${EMAIL_SITE_URL}" target="_blank" rel="noopener noreferrer" style="text-decoration:none"><img src="${EMAIL_LOGO_URL}" width="30" height="30" alt="News Radar" style="display:block;border:0;width:30px;height:30px"></a>
          </td>
          <td style="vertical-align:middle">
            <h1 style="margin:0;font-size:22px;line-height:1.3;color:#111827;font-weight:700"><a href="${EMAIL_SITE_URL}" target="_blank" rel="noopener noreferrer" style="color:#111827;text-decoration:none;font-weight:700">${escapeHtml(EMAIL_BRAND)}</a></h1>
          </td>
        </tr>
      </table>
      <ol style="padding-left:22px;margin:0">${listHtml}</ol>
      <p style="color:#9ca3af;font-size:12px">由 news-radar 自动生成 · 仅推送本次新增内容</p>
    </div>`;
}

/** Telegram 推送：未配置凭证则跳过；失败向上抛出由调用方降级。 */
export async function sendTelegram(items, env, limit = 10) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    return { channel: 'telegram', status: 'skipped' };
  }
  if (items.length === 0) return { channel: 'telegram', status: 'empty' };

  const selected = items.slice(0, limit);
  const lines = selected.map((item, index) => {
    const meta = `${escapeHtml(item.sourceName)} · ${item.lang === 'zh' ? '中文' : '英文'} · ${escapeHtml(formatDate(item.publishedAt))}`;
    return `${index + 1}. <a href="${escapeHtml(item.link)}">${escapeHtml(item.title)}</a>\n   ${meta}`;
  });
  const today = formatToday();
  let text = `<b>${escapeHtml(EMAIL_BRAND)} · ${escapeHtml(today)}</b>\n\n${lines.join('\n\n')}`;
  if (text.length > 4000) text = `${text.slice(0, 3990)}\n…`;

  const response = await fetch(
    `https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: env.TELEGRAM_CHAT_ID,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        text,
      }),
    },
  );

  if (!response.ok) {
    throw new Error(`Telegram HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`);
  }
  return { channel: 'telegram', status: 'sent', count: selected.length };
}

/** 邮件推送：未配置 SMTP 则跳过；发送前用免费模型总结每篇文章，失败回退原始摘要。 */
export async function sendEmail(items, env, limit = 10) {
  const hasSmtp = env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS && (env.MAIL_TO || env.SMTP_USER);
  if (!hasSmtp) return { channel: 'email', status: 'skipped' };
  if (items.length === 0) return { channel: 'email', status: 'empty' };

  const selected = items.slice(0, limit);
  const summaryCachePath =
    String(env.EMAIL_SUMMARY_CACHE_PATH || '').trim() ||
    path.join(process.cwd(), 'data/email-summary-cache.json');
  const summaryResult = await summarizeEmailSummaries(selected, {
    env,
    cachePath: summaryCachePath,
  }).catch((error) => ({
    status: 'fallback',
    provider: null,
    model: null,
    summaries: selected.map((item) => String(item.summary ?? '').trim()),
    fromCache: 0,
    generated: 0,
    error: describeError(error),
  }));
  const cachedNote = summaryResult.fromCache
    ? `（缓存命中 ${summaryResult.fromCache}/${selected.length}）`
    : '';
  if (summaryResult.status === 'ok') {
    console.log(
      `[notify] 邮件摘要模型: ${summaryResult.provider}/${summaryResult.model}${cachedNote}`,
    );
  } else if (summaryResult.status === 'cached') {
    console.log(`[notify] 邮件摘要: 全部命中缓存 (${summaryResult.fromCache}/${selected.length})`);
  } else if (summaryResult.status === 'fallback') {
    console.warn(
      `[notify] 邮件摘要生成失败，已使用原文摘要${cachedNote}: ${summaryResult.error ?? '未知错误'}`,
    );
  } else if (summaryResult.status === 'skipped') {
    console.log('[notify] 邮件摘要: 未配置 OPENROUTER_API_KEY 或 NVIDIA_API_KEY，使用原文摘要');
  }

  const port = Number(env.SMTP_PORT || 587);
  const transporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    connectionTimeout: SMTP_TIMEOUT_MS,
    greetingTimeout: SMTP_TIMEOUT_MS,
    socketTimeout: SMTP_TIMEOUT_MS * 2,
  });

  const today = formatToday();
  const subject = buildEmailSubject(today);
  const fromAddress = String(env.MAIL_FROM || env.SMTP_USER).trim();
  const from = /<[^>]+>/.test(fromAddress)
    ? fromAddress
    : { name: EMAIL_BRAND, address: fromAddress };
  const message = {
    from,
    to: env.MAIL_TO || env.SMTP_USER,
    subject,
    text: buildPlainList(selected),
    html: buildEmailHtml({ items: selected, summaries: summaryResult.summaries, today }),
  };

  let sentAttempt = 0;
  for (let attempt = 1; attempt <= SMTP_MAX_ATTEMPTS; attempt++) {
    sentAttempt = attempt;
    try {
      await transporter.sendMail(message);
      if (attempt > 1) console.log(`[notify] 邮件第 ${attempt} 次尝试发送成功`);
      break;
    } catch (error) {
      const messageText = describeError(error);
      if (attempt >= SMTP_MAX_ATTEMPTS || !isRetryableSmtpError(error)) throw error;
      const waitMs = SMTP_RETRY_DELAY_MS * attempt;
      console.warn(
        `[notify] 邮件发送失败（第 ${attempt}/${SMTP_MAX_ATTEMPTS} 次）: ${messageText}，${waitMs / 1000}s 后重试`,
      );
      await sleep(waitMs);
    }
  }

  return {
    channel: 'email',
    status: 'sent',
    count: selected.length,
    attempts: sentAttempt,
    summaryStatus: summaryResult.status,
    ...(summaryResult.provider
      ? { summaryProvider: summaryResult.provider, summaryModel: summaryResult.model }
      : {}),
    ...(summaryResult.fromCache ? { summaryFromCache: summaryResult.fromCache } : {}),
  };
}

/** 依次推送，任一渠道失败不影响其他渠道。 */
export async function notifyAll(items, env, limit = 10) {
  const channels = [sendTelegram, sendEmail];
  const results = [];

  for (const send of channels) {
    try {
      results.push(await send(items, env, limit));
    } catch (error) {
      results.push({
        channel: send === sendTelegram ? 'telegram' : 'email',
        status: 'failed',
        error: describeError(error),
      });
    }
  }
  return results;
}
