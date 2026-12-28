const RESEND_API_URL = 'https://api.resend.com/emails';

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function isEmailConfigured() {
  return Boolean(process.env.RESEND_API_KEY);
}

export async function sendPasswordResetEmail({ to, name, resetUrl }) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM || 'SubsPulse <onboarding@resend.dev>';

  if (!apiKey) {
    if (process.env.NODE_ENV === 'production') {
      console.warn('RESEND_API_KEY is not set; password reset email was not sent.');
    } else {
      console.log(`[DEV EMAIL] Password reset link for ${to}: ${resetUrl}`);
    }
    return { delivered: false, devLogged: process.env.NODE_ENV !== 'production' };
  }

  const safeName = escapeHtml(name || 'there');
  const safeUrl = escapeHtml(resetUrl);

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; padding: 32px 24px; background: #090B10; color: #f4f4f5; border-radius: 16px;">
      <h1 style="font-size: 20px; font-weight: 700; margin: 0 0 12px; color: #fafafa;">Reset your SubsPulse password</h1>
      <p style="font-size: 14px; line-height: 1.6; color: #a1a1aa; margin: 0 0 24px;">
        Hi ${safeName}, we received a request to reset the password for your SubsPulse account. Click the button below to choose a new password. This link expires in 1 hour.
      </p>
      <a href="${safeUrl}" style="display: inline-block; padding: 12px 22px; background: #34d399; color: #090b10; font-weight: 600; font-size: 14px; text-decoration: none; border-radius: 10px;">
        Reset Password
      </a>
      <p style="font-size: 12px; line-height: 1.6; color: #71717a; margin: 24px 0 0;">
        If you didn't request this, you can safely ignore this email—your password will remain unchanged.
      </p>
      <p style="font-size: 11px; color: #52525b; word-break: break-all; margin: 16px 0 0;">
        Or copy and paste this link: ${safeUrl}
      </p>
    </div>
  `.trim();

  const text = [
    `Hi ${name || 'there'},`,
    '',
    'We received a request to reset the password for your SubsPulse account.',
    'Open the link below to set a new password (expires in 1 hour):',
    resetUrl,
    '',
    "If you didn't request this, you can safely ignore this email.",
  ].join('\n');

  const response = await fetch(RESEND_API_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [to],
      subject: 'Reset your SubsPulse password',
      html,
      text,
    }),
  });

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    throw new Error(`Resend HTTP ${response.status}: ${errBody.slice(0, 200)}`);
  }

  return { delivered: true };
}
