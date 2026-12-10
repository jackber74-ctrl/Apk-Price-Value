// Correo de la contabilidad (informes y recordatorios) con Resend por su API HTTP.
// Usa las mismas variables que el resto de la app: RESEND_API_KEY y MAIL_FROM. Sin RESEND_API_KEY no se envía nada.

export type AccMail = { to: string; subject: string; html: string; text: string; attachments?: { filename: string; content: string }[] };

export const mailConfigured = () => !!process.env.RESEND_API_KEY?.trim();

export async function sendMail(mail: AccMail): Promise<boolean> {
  const key = process.env.RESEND_API_KEY?.trim();
  if (!key) {
    if (process.env.NODE_ENV !== 'production') console.log(`[correo] Para: ${mail.to}\nAsunto: ${mail.subject}\n\n${mail.text}`);
    return false;
  }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: process.env.MAIL_FROM?.trim() || 'Apk Price Value <onboarding@resend.dev>',
        to: [mail.to], subject: mail.subject, html: mail.html, text: mail.text, attachments: mail.attachments,
      }),
    });
    if (!res.ok) console.error('[correo] Resend respondió', res.status, (await res.text()).slice(0, 300));
    return res.ok;
  } catch (e) {
    console.error('[correo] Error al enviar:', e);
    return false;
  }
}
