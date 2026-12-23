export interface UploadNotificationPayload {
  channelLabel?: string;
  title: string;
  videoUrl: string;
  scheduledIst: string;
  videoSummary: string;
  remainingVideos: number;
}

async function postWhatsAppMessage(
  phoneNumberId: string,
  token: string,
  body: Record<string, unknown>
): Promise<{ ok: boolean; error?: string }> {
  const endpoint = `https://graph.facebook.com/v21.0/${phoneNumberId}/messages`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (res.ok) return { ok: true };
  return { ok: false, error: await res.text() };
}

/**
 * Sends a WhatsApp notification via Meta WhatsApp Cloud API.
 * Tries custom template -> free-form text -> pre-approved hello_world fallback.
 */
export async function sendUploadNotification(
  payload: UploadNotificationPayload
): Promise<void> {
  const token = process.env.WHATSAPP_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const to = (process.env.WHATSAPP_TO || '').replace(/[^0-9]/g, '');
  const templateName = process.env.WHATSAPP_TEMPLATE_NAME;

  const messageText = [
    `✅ YouTube Short Uploaded!${payload.channelLabel ? ` (${payload.channelLabel})` : ''}`,
    `🎬 Title: ${payload.title}`,
    `⏰ Status: ${payload.scheduledIst}`,
    `🔗 Link: ${payload.videoUrl}`,
    `📝 About: ${payload.videoSummary}`,
    `📦 Queue left: ${payload.remainingVideos} videos`,
  ].join('\n');

  if (token && phoneNumberId && to) {
    let sent = false;

    if (templateName) {
      const res = await postWhatsAppMessage(phoneNumberId, token, {
        messaging_product: 'whatsapp',
        to,
        type: 'template',
        template: {
          name: templateName,
          language: { code: 'en' },
          components: [
            {
              type: 'body',
              parameters: [
                { type: 'text', text: payload.title.slice(0, 120) },
                { type: 'text', text: payload.scheduledIst },
                { type: 'text', text: payload.videoUrl },
              ],
            },
          ],
        },
      });
      if (res.ok) {
        console.log(`[WhatsApp] Template "${templateName}" sent to +${to}`);
        sent = true;
      } else {
        console.warn(`[WhatsApp] Template "${templateName}" failed, trying text fallback: ${res.error}`);
      }
    }

    if (!sent) {
      const textRes = await postWhatsAppMessage(phoneNumberId, token, {
        messaging_product: 'whatsapp',
        to,
        type: 'text',
        text: { body: messageText },
      });
      if (textRes.ok) {
        console.log(`[WhatsApp] Text notification sent to +${to}`);
        sent = true;
      } else {
        console.warn(`[WhatsApp] Text send failed (likely outside 24h window), trying hello_world: ${textRes.error}`);
      }
    }

    if (!sent) {
      const hwRes = await postWhatsAppMessage(phoneNumberId, token, {
        messaging_product: 'whatsapp',
        to,
        type: 'template',
        template: { name: 'hello_world', language: { code: 'en_US' } },
      });
      if (hwRes.ok) {
        console.log(`[WhatsApp] Fallback hello_world sent to +${to}`);
      } else {
        console.error(`[WhatsApp] All send attempts failed: ${hwRes.error}`);
      }
    }
  } else {
    console.log(
      '[WhatsApp] WHATSAPP_TOKEN or WHATSAPP_PHONE_NUMBER_ID not set yet. Skipping WhatsApp send.'
    );
  }

  // Optional free Telegram backup alert if TELEGRAM_ALERT_CHAT_ID + BOT_TOKEN are set
  const botToken = process.env.BOT_TOKEN;
  const tgChatId = process.env.TELEGRAM_ALERT_CHAT_ID;
  if (botToken && tgChatId) {
    await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: tgChatId, text: messageText }),
    }).catch((err) => console.warn(`[Telegram] Alert failed: ${err.message}`));
  }
}
