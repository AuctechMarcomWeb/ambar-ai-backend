/**
 * HTML email template for Login OTP.
 * Raw OTP value must never be logged; it is passed here only to embed in the email body.
 */

/**
 * @param {object} opts
 * @param {string} opts.name         User's display name
 * @param {string} opts.otp          6-digit OTP (not stored/logged)
 * @param {number} opts.expiryMinutes OTP validity in minutes
 * @returns {{ subject: string, html: string }}
 */
export function loginOtpTemplate({ name, otp, expiryMinutes }) {
  const subject = "Your Amber AI Login OTP";

  const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <title>Login OTP</title>
  <style>
    body { margin: 0; padding: 0; background: #f4f6f8; font-family: 'Segoe UI', Arial, sans-serif; }
    .wrapper { max-width: 560px; margin: 40px auto; background: #ffffff; border-radius: 8px; overflow: hidden; box-shadow: 0 2px 8px rgba(0,0,0,0.08); }
    .header { background: #1a237e; padding: 32px 40px; text-align: center; }
    .header h1 { color: #ffffff; margin: 0; font-size: 24px; letter-spacing: 1px; }
    .body { padding: 32px 40px; }
    .body p { color: #374151; font-size: 15px; line-height: 1.6; margin: 0 0 16px; }
    .otp-box { background: #f0f4ff; border: 2px dashed #1a237e; border-radius: 8px; text-align: center; padding: 20px; margin: 24px 0; }
    .otp-box span { font-size: 36px; font-weight: 700; letter-spacing: 10px; color: #1a237e; }
    .expiry { color: #6b7280; font-size: 13px; text-align: center; margin-top: -8px; }
    .warning { background: #fff7ed; border-left: 4px solid #f59e0b; padding: 12px 16px; border-radius: 4px; margin: 24px 0; }
    .warning p { color: #92400e; font-size: 13px; margin: 0; }
    .footer { background: #f9fafb; border-top: 1px solid #e5e7eb; padding: 20px 40px; text-align: center; }
    .footer p { color: #9ca3af; font-size: 12px; margin: 0; }
  </style>
</head>
<body>
  <div class="wrapper">
    <div class="header">
      <h1>Amber AI</h1>
    </div>
    <div class="body">
      <p>Hello <strong>${name}</strong>,</p>
      <p>Use the following OTP to log in to your Amber AI account. This code is valid for <strong>${expiryMinutes} minutes</strong>.</p>
      <div class="otp-box">
        <span>${otp}</span>
      </div>
      <p class="expiry">Expires in ${expiryMinutes} minutes</p>
      <div class="warning">
        <p>⚠️ <strong>Security notice:</strong> Do not share this OTP with anyone. Amber AI will never ask for your OTP over phone or email. If you did not request this, please ignore this email.</p>
      </div>
      <p>If you have any questions, contact your system administrator.</p>
    </div>
    <div class="footer">
      <p>&copy; ${new Date().getFullYear()} Amber AI. All rights reserved.</p>
      <p>This is an automated message. Please do not reply to this email.</p>
    </div>
  </div>
</body>
</html>
  `.trim();

  return { subject, html };
}
