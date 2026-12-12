import { Injectable, Logger } from '@nestjs/common';

export interface LicenseEmailPayload {
  toEmail: string;
  customerName?: string | null;
  companyName?: string | null;
  licenseKey: string;
  signedToken: string;
  planTier: string;
  billingCycle: string;
  expiresAt?: string | null;
  invoiceNumber?: string | null;
  totalAmountInr?: number | null;
}

@Injectable()
export class MailerService {
  private readonly logger = new Logger(MailerService.name);

  async sendLicenseEmail(payload: LicenseEmailPayload): Promise<{ sent: boolean; provider: string }> {
    const portalBase =
      process.env.STOREFRONT_PUBLIC_URL?.replace(/\/+$/, '') ||
      'https://dgyard-one.dgyard.workers.dev';
    const activateUrl = `${portalBase}/activate?licenseKey=${encodeURIComponent(
      payload.licenseKey,
    )}&email=${encodeURIComponent(payload.toEmail)}`;

    const subject = `Your D.G.Yard One License Key (${payload.licenseKey})`;
    const expiryLabel = payload.expiresAt
      ? new Date(payload.expiresAt).toLocaleDateString('en-IN')
      : 'Lifetime / Perpetual';

    const textBody = [
      `Hello ${payload.customerName || 'Partner'},`,
      '',
      `Thank you for choosing D.G.Yard One! Your software license is ready.`,
      '',
      `License Key: ${payload.licenseKey}`,
      `Plan: ${payload.planTier} (${payload.billingCycle})`,
      `Validity: ${expiryLabel}`,
      ...(payload.invoiceNumber ? [`Invoice Number: ${payload.invoiceNumber}`] : []),
      ...(payload.totalAmountInr ? [`Amount Paid: INR ${payload.totalAmountInr}`] : []),
      '',
      `Activate Online / Create Workspace:`,
      activateUrl,
      '',
      `Offline Desktop Token (.cosmolicense):`,
      payload.signedToken,
      '',
      `Support: ${process.env.SEED_OWNER_EMAIL || 'support@dgyard.com'}`,
    ].join('\n');

    const htmlBody = `
      <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#0f172a">
        <h2 style="color:#4338ca;margin-bottom:4px">D.G.Yard One Software License</h2>
        <p style="font-size:13px;color:#475569">Hello ${payload.customerName || 'Partner'}, thank you for your purchase.</p>
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px;margin:16px 0">
          <div style="font-size:11px;text-transform:uppercase;color:#64748b">License Key</div>
          <div style="font-size:18px;font-weight:800;font-family:monospace;color:#1e1b4b;margin:4px 0">${payload.licenseKey}</div>
          <div style="font-size:12px;color:#334155">Plan: <strong>${payload.planTier}</strong> (${payload.billingCycle}) &bull; Validity: <strong>${expiryLabel}</strong></div>
          ${payload.invoiceNumber ? `<div style="font-size:12px;color:#334155;margin-top:4px">Tax Invoice: <strong>${payload.invoiceNumber}</strong></div>` : ''}
        </div>
        <p><a href="${activateUrl}" style="display:inline-block;background:#4f46e5;color:#fff;padding:11px 20px;border-radius:8px;text-decoration:none;font-weight:bold;font-size:13px">Activate D.G.Yard One</a></p>
        <p style="font-size:11px;color:#64748b;margin-top:18px">An offline .cosmolicense activation file is attached for air-gapped Windows Desktop PCs.</p>
      </div>
    `;

    const resendKey = process.env.RESEND_API_KEY?.trim();
    if (resendKey) {
      try {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: process.env.RESEND_FROM_EMAIL?.trim() || 'D.G.Yard One <onboarding@resend.dev>',
            to: [payload.toEmail],
            subject,
            text: textBody,
            html: htmlBody,
            attachments: [
              {
                filename: `${payload.licenseKey}.cosmolicense`,
                content: Buffer.from(payload.signedToken, 'utf8').toString('base64'),
              },
            ],
          }),
        });
        if (res.ok) return { sent: true, provider: 'resend' };
        const errText = await res.text();
        this.logger.warn(`Resend email delivery returned ${res.status}: ${errText}`);
      } catch (err) {
        this.logger.warn(`Resend delivery error: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    const webhookUrl = process.env.EMAIL_WEBHOOK_URL?.trim();
    if (webhookUrl) {
      try {
        const res = await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...payload, subject, textBody, activateUrl }),
        });
        if (res.ok) return { sent: true, provider: 'webhook' };
      } catch (err) {
        this.logger.warn(`Email webhook error: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    this.logger.log(
      `[Email skipped: configure RESEND_API_KEY or EMAIL_WEBHOOK_URL] License ${payload.licenseKey} ready for ${payload.toEmail}`,
    );
    return { sent: false, provider: 'none' };
  }

  async sendDocumentPdfEmail(payload: {
    toEmail: string;
    subject: string;
    textBody: string;
    filename: string;
    pdfBase64: string;
    replyToEmail?: string | null;
    fromName?: string | null;
  }): Promise<{ sent: boolean; provider: string }> {
    const cleanFilename = payload.filename.replace(/[^a-z0-9._-]+/gi, '_').replace(/\.pdf$/i, '') + '.pdf';
    const cleanBase64 = payload.pdfBase64.replace(/^data:application\/pdf;base64,/, '').trim();
    const fromHeader = process.env.RESEND_FROM_EMAIL?.trim() || 'D.G.Yard One <onboarding@resend.dev>';

    const resendKey = process.env.RESEND_API_KEY?.trim();
    if (resendKey) {
      try {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: fromHeader,
            to: [payload.toEmail],
            ...(payload.replyToEmail ? { reply_to: payload.replyToEmail } : {}),
            subject: payload.subject,
            text: payload.textBody,
            attachments: [
              {
                filename: cleanFilename,
                content: cleanBase64,
              },
            ],
          }),
        });
        if (res.ok) return { sent: true, provider: 'resend' };
        const errText = await res.text();
        this.logger.warn(`Resend PDF email returned ${res.status}: ${errText}`);
      } catch (err) {
        this.logger.warn(`Resend PDF email error: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    const webhookUrl = process.env.EMAIL_WEBHOOK_URL?.trim();
    if (webhookUrl) {
      try {
        const res = await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'DOCUMENT_PDF',
            toEmail: payload.toEmail,
            subject: payload.subject,
            textBody: payload.textBody,
            filename: cleanFilename,
            pdfBase64: cleanBase64,
            replyToEmail: payload.replyToEmail ?? null,
            fromName: payload.fromName ?? null,
          }),
        });
        if (res.ok) return { sent: true, provider: 'webhook' };
      } catch (err) {
        this.logger.warn(`PDF email webhook error: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    return { sent: false, provider: 'none' };
  }
}
