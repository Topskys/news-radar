import { resolve4 } from 'node:dns/promises';
import { isIP, isIPv4 } from 'node:net';
import nodemailer from 'nodemailer';
import { buildRuleEmailDigest, prepareEmailDigest, selectByRule } from './email-digest.mjs';

export const EMAIL_BRAND = 'News Radar Daily';
const EMAIL_SITE_URL = 'https://topskys.github.io/news-radar/';
const EMAIL_LOGO_URL = 'https://topskys.github.io/news-radar/icon.svg';
const EMAIL_DOCUMENT_URL = 'https://topskys.github.io/news-radar/docs/github-ranking/';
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
  const rawResponseCode = error.responseCode;
  const responseCode =
    rawResponseCode === null || rawResponseCode === undefined || rawResponseCode === ''
      ? Number.NaN
      : Number(rawResponseCode);
  // SMTP 4xx 视为临时错误可重试；5xx（含认证失败）不重试。
  if (Number.isFinite(responseCode) && responseCode >= 400) return responseCode < 500;
  const code = typeof error.code === 'string' ? error.code.toUpperCase() : '';
  return RETRYABLE_SMTP_CODES.has(code);
}

function hasSmtpConfig(env) {
  return Boolean(
    env && env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS && (env.MAIL_TO || env.SMTP_USER),
  );
}

/**
 * 解析 SMTP_HOST 的 IPv4 地址，绕开 Node happy-eyeballs 250ms 超时导致的
 * IPv6 ENETUNREACH / ETIMEDOUT。SMTP_HOST 本身是 IP 或解析失败时回退原 host。
 */
async function resolveSmtpHost(host) {
  const original = String(host ?? '').trim();
  if (!original) return original;
  const bare =
    original.startsWith('[') && original.endsWith(']') ? original.slice(1, -1) : original;
  if (isIP(bare)) return original;
  try {
    const records = await resolve4(bare);
    const addresses = Array.isArray(records) ? records : [];
    for (const record of addresses) {
      const address = typeof record === 'string' ? record : record?.address;
      if (typeof address === 'string' && isIPv4(address)) return address;
    }
  } catch (error) {
    console.warn(`[notify] SMTP_HOST IPv4 解析失败，回退原主机名: ${describeError(error)}`);
  }
  return original;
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

function formatMeta(item) {
  const source = String(item?.sourceName ?? '').trim();
  const date = formatDate(item?.publishedAt);
  return [source, date].filter(Boolean).join(' · ');
}

export function formatToday(date = new Date()) {
  return new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai' }).format(date);
}

export function buildEmailSubject(today = formatToday()) {
  return `${EMAIL_BRAND} · ${today}`;
}

function buildEmailText({
  items = [],
  summaries = [],
  reasons = [],
  intro = '',
  today = formatToday(),
} = {}) {
  const lines = [`${EMAIL_BRAND} · ${today}`, `Document: ${EMAIL_DOCUMENT_URL}`];
  if (intro) {
    lines.push('', '今日导读', intro);
  }
  lines.push('');
  const listLines = items.map((item, index) => {
    const summary = summaries[index] ?? item.summary ?? '';
    const reason = reasons[index] ?? item.reason ?? '';
    const meta = formatMeta(item);
    const parts = [`${index + 1}. ${item.title ?? ''}`, `   ${meta}`];
    if (summary) parts.push(`   ${summary}`);
    if (reason) parts.push(`   推荐理由：${reason}`);
    parts.push(`   ${item.link ?? ''}`);
    return parts.join('\n');
  });
  lines.push(listLines.join('\n\n'));
  lines.push('', '由 news-radar 自动生成 · 每日编辑精选');
  return lines.join('\n');
}

export function buildEmailHtml({ items = [], summaries = [], reasons = [], intro = '' } = {}) {
  const listHtml = items
    .map((item, index) => {
      const summary = summaries[index] ?? item.summary ?? '';
      const reason = reasons[index] ?? item.reason ?? '';
      const reasonHtml = reason
        ? `<div style="margin-top:8px;padding:8px 10px;background-color:#f9fafb;border-left:3px solid #111827;color:#374151;font-size:13px;line-height:1.6;border-radius:2px"><strong style="color:#111827">推荐理由：</strong>${escapeHtml(reason)}</div>`
        : '';
      return `
        <li style="margin-bottom:18px;padding-bottom:16px;border-bottom:1px solid #e5e7eb">
          <strong><a href="${escapeHtml(item.link)}" style="color:#111827;text-decoration:none;font-weight:700">${escapeHtml(item.title)}</a></strong>
          <div style="color:#6b7280;font-size:12px;line-height:1.5;margin-top:4px">
            ${escapeHtml(formatMeta(item))}
          </div>
          <div style="margin-top:6px;font-size:14px;line-height:1.7;color:#374151">${escapeHtml(summary)}</div>
          ${reasonHtml}
        </li>`;
    })
    .join('');

  const introHtml = intro
    ? `<div style="margin-bottom:20px;padding:14px 16px;background-color:#f9fafb;border:1px solid #e5e7eb;border-radius:8px">
        <div style="font-size:13px;font-weight:700;color:#111827;margin-bottom:6px">今日导读</div>
        <p style="margin:0;font-size:14px;line-height:1.7;color:#374151">${escapeHtml(intro)}</p>
      </div>`
    : '';

  return `<div style="margin:0;padding:24px 16px;background-color:#ffffff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827">
      <div style="max-width:640px;margin:0 auto;background-color:#ffffff">
        <table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin-bottom:18px">
          <tr>
            <td style="vertical-align:middle;padding-right:10px">
              <a href="${EMAIL_SITE_URL}" target="_blank" rel="noopener noreferrer" style="text-decoration:none"><img src="${EMAIL_LOGO_URL}" width="30" height="30" alt="News Radar" style="display:block;border:0;width:30px;height:30px"></a>
            </td>
            <td style="vertical-align:middle">
              <h1 style="margin:0;font-size:22px;line-height:1.3;color:#111827;font-weight:700"><a href="${EMAIL_SITE_URL}" target="_blank" rel="noopener noreferrer" style="color:#111827;text-decoration:none;font-weight:700">${escapeHtml(EMAIL_BRAND)}</a></h1>
            </td>
            <td style="vertical-align:middle;padding-left:14px">
              <a href="${EMAIL_DOCUMENT_URL}" target="_blank" rel="noopener noreferrer" style="color:#6b7280;text-decoration:none;font-size:13px;font-weight:600">Document</a>
            </td>
          </tr>
        </table>
        ${introHtml}
        <ol style="padding-left:22px;margin:0">${listHtml}</ol>
        <p style="color:#9ca3af;font-size:12px;line-height:1.6;margin:20px 0 0">由 news-radar 自动生成 · 每日编辑精选</p>
      </div>
    </div>`;
}

function logEmailDigest(digest, count) {
  const cacheNote = digest.fromCache ? `（缓存命中 ${digest.fromCache}/${count}）` : '';
  if (digest.curatedBy === 'ai') {
    console.log(`[notify] 邮件精选模型: ${digest.provider}/${digest.model}${cacheNote}`);
  } else if (digest.status === 'skipped') {
    console.log(
      '[notify] 邮件精选: 未配置 OPENROUTER_API_KEY 或 NVIDIA_API_KEY，使用规则排序与原文摘要',
    );
  } else if (digest.error) {
    console.warn(
      `[notify] 邮件精选生成失败，已回退规则排序与原文摘要${cacheNote}: ${digest.error}`,
    );
  } else {
    console.log('[notify] 邮件精选: 使用规则排序与原文摘要');
  }
}

/** Telegram 推送：未配置凭证则跳过；失败向上抛出由调用方降级。 */
export async function sendTelegram(items, env = process.env, limit = 10, options = {}) {
  if (!env?.TELEGRAM_BOT_TOKEN || !env?.TELEGRAM_CHAT_ID) {
    return { channel: 'telegram', status: 'skipped' };
  }
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) return { channel: 'telegram', status: 'empty' };

  const requestedLimit = Number(limit);
  const effectiveLimit =
    Number.isFinite(requestedLimit) && requestedLimit > 0 ? Math.floor(requestedLimit) : 10;
  const selected =
    Array.isArray(options.selectedItems) && options.selectedItems.length > 0
      ? options.selectedItems.slice(0, effectiveLimit)
      : selectByRule(list, effectiveLimit);
  const lines = selected.map((item, index) => {
    const meta = escapeHtml(formatMeta(item));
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
  return {
    channel: 'telegram',
    status: 'sent',
    count: selected.length,
    selectedIds: selected.map((item) => String(item?.id ?? '')),
  };
}

/** 邮件推送：未配置 SMTP 则跳过；发送前完成 AI 精选与内容生成，失败回退规则排序与原文摘要。 */
export async function sendEmail(candidates, env = process.env, limit = 10, options = {}) {
  const list = Array.isArray(candidates) ? candidates : [];
  if (!hasSmtpConfig(env)) return { channel: 'email', status: 'skipped' };
  if (list.length === 0) return { channel: 'email', status: 'empty' };

  let digest = options.prepared;
  if (!digest) {
    try {
      digest = await prepareEmailDigest(list, env, limit);
    } catch (error) {
      digest = buildRuleEmailDigest(list, limit, {
        error: describeError(error),
        status: 'fallback',
      });
    }
  }
  const selected = Array.isArray(digest?.selected) ? digest.selected : [];
  if (selected.length === 0) return { channel: 'email', status: 'empty' };

  const selectedItems = selected.map((entry) => entry.item);
  const summaries = selected.map((entry) => String(entry.summary ?? ''));
  const reasons = selected.map((entry) => String(entry.reason ?? ''));
  const selectedIds = selectedItems.map((item) => String(item?.id ?? ''));
  logEmailDigest(digest, selectedItems.length);

  const smtpHost = String(env.SMTP_HOST).trim();
  const resolvedHost = await resolveSmtpHost(smtpHost);
  const smtpUser = String(env.SMTP_USER).trim();
  const smtpPass = String(env.SMTP_PASS).trim();
  const port = Number(env.SMTP_PORT || 587);
  const transporter = nodemailer.createTransport({
    host: resolvedHost,
    port,
    secure: port === 465,
    auth: { user: smtpUser, pass: smtpPass },
    connectionTimeout: SMTP_TIMEOUT_MS,
    greetingTimeout: SMTP_TIMEOUT_MS,
    socketTimeout: SMTP_TIMEOUT_MS * 2,
    tls: { servername: smtpHost },
  });

  const today = formatToday();
  const subject = buildEmailSubject(today);
  const fromAddress = String(env.MAIL_FROM || smtpUser).trim();
  const from = /<[^>]+>/.test(fromAddress)
    ? fromAddress
    : { name: EMAIL_BRAND, address: fromAddress };
  const message = {
    from,
    to: String(env.MAIL_TO || smtpUser).trim(),
    subject,
    text: buildEmailText({
      items: selectedItems,
      summaries,
      reasons,
      intro: digest.intro ?? '',
      today,
    }),
    html: buildEmailHtml({
      items: selectedItems,
      summaries,
      reasons,
      intro: digest.intro ?? '',
    }),
  };

  let sentAttempt = 0;
  try {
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
  } finally {
    try {
      transporter.close?.();
    } catch {
      // 关闭失败不影响发送结果
    }
  }

  return {
    channel: 'email',
    status: 'sent',
    count: selectedItems.length,
    selectedIds,
    attempts: sentAttempt,
    curatedBy: digest.curatedBy === 'ai' ? 'ai' : 'rule',
    summaryStatus: digest.status ?? (digest.curatedBy === 'ai' ? 'ok' : 'fallback'),
    ...(digest.provider ? { summaryProvider: digest.provider, summaryModel: digest.model } : {}),
    ...(digest.fromCache ? { summaryFromCache: digest.fromCache } : {}),
  };
}

/** 依次推送，任一渠道失败不影响其他渠道；配置邮件时两渠道共用同一批精选结果。 */
export async function notifyAll(candidates, env = process.env, limit = 10) {
  const list = Array.isArray(candidates) ? candidates : [];
  const emailConfigured = hasSmtpConfig(env);
  let prepared = null;

  if (list.length > 0) {
    if (emailConfigured) {
      try {
        prepared = await prepareEmailDigest(list, env, limit);
      } catch (error) {
        prepared = buildRuleEmailDigest(list, limit, {
          error: describeError(error),
          status: 'fallback',
        });
      }
    } else {
      prepared = buildRuleEmailDigest(list, limit);
    }
  }
  const selectedItems = Array.isArray(prepared?.selected)
    ? prepared.selected.map((entry) => entry.item)
    : [];

  const channels = [
    { channel: 'telegram', run: () => sendTelegram(list, env, limit, { selectedItems }) },
    { channel: 'email', run: () => sendEmail(list, env, limit, { prepared }) },
  ];
  const results = [];

  for (const { channel, run } of channels) {
    try {
      results.push(await run());
    } catch (error) {
      results.push({
        channel,
        status: 'failed',
        error: describeError(error),
      });
    }
  }
  return results;
}
