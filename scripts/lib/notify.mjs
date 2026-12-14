import nodemailer from 'nodemailer';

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

function buildPlainList(items) {
  return items
    .map((item, index) => {
      const meta = `${item.sourceName} · ${item.lang === 'zh' ? '中文' : '英文'} · ${formatDate(item.publishedAt)}`;
      return `${index + 1}. ${item.title}\n   ${meta}\n   ${item.link}`;
    })
    .join('\n\n');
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
  const today = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai' }).format(new Date());
  let text = `<b>🤖 AI 资讯速递 · ${escapeHtml(today)}</b>\n\n${lines.join('\n\n')}`;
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

/** 邮件推送：未配置 SMTP 则跳过；失败向上抛出由调用方降级。 */
export async function sendEmail(items, env, limit = 10) {
  const hasSmtp = env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS && (env.MAIL_TO || env.SMTP_USER);
  if (!hasSmtp) return { channel: 'email', status: 'skipped' };
  if (items.length === 0) return { channel: 'email', status: 'empty' };

  const selected = items.slice(0, limit);
  const port = Number(env.SMTP_PORT || 587);
  const transporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
  });

  const today = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai' }).format(new Date());
  const listHtml = selected
    .map(
      (item, index) => `
        <li style="margin-bottom:16px">
          <strong>${index + 1}. <a href="${escapeHtml(item.link)}" style="color:#2563eb">${escapeHtml(item.title)}</a></strong>
          <div style="color:#6b7280;font-size:12px;margin-top:4px">
            ${escapeHtml(item.sourceName)} · ${item.lang === 'zh' ? '中文' : '英文'} · ${escapeHtml(formatDate(item.publishedAt))}
          </div>
          <div style="margin-top:4px;font-size:13px">${escapeHtml(item.summary)}</div>
        </li>`,
    )
    .join('');

  await transporter.sendMail({
    from: env.MAIL_FROM || env.SMTP_USER,
    to: env.MAIL_TO || env.SMTP_USER,
    subject: `AI 资讯速递 · ${today}`,
    text: buildPlainList(selected),
    html: `<div style="font-family:sans-serif;max-width:640px;margin:auto">
      <h2>🤖 AI 资讯速递 · ${escapeHtml(today)}</h2>
      <ol style="padding-left:20px">${listHtml}</ol>
      <p style="color:#9ca3af;font-size:12px">由 news-radar 自动生成 · 仅推送本次新增内容</p>
    </div>`,
  });

  return { channel: 'email', status: 'sent', count: selected.length };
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
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return results;
}
