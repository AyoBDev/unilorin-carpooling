'use strict';

const { logger } = require('../../shared/utils/logger');

const SENDGRID_API_URL = 'https://api.sendgrid.com/v3/mail/send';

/**
 * SendGrid transactional email provider.
 *
 * Implements the same interface as BrevoProvider (send / sendBatch) so it is a
 * drop-in replacement. Uses the SendGrid v3 Mail Send API, which accepts a
 * single triggered email to a specific recipient — the shape required for
 * verification, password-reset, and booking notifications.
 *
 * SendGrid supports Single Sender Verification, so it can be used with a
 * verified individual sender address (e.g. a Gmail address) without owning a
 * custom domain, which suits the Phase 1 deployment.
 */
class SendGridProvider {
  constructor({ apiKey, senderEmail, senderName }) {
    this.apiKey = apiKey;
    this.senderEmail = senderEmail;
    this.senderName = senderName;
  }

  /**
   * Send a single email.
   * @param {Object} msg
   * @param {string} msg.to - Recipient email address.
   * @param {string} msg.subject
   * @param {string} msg.htmlContent
   * @param {string} [msg.textContent]
   * @param {string} [msg.replyTo]
   * @param {string[]} [msg.tags] - Mapped to SendGrid categories.
   * @returns {Promise<{messageId: string|null, accepted: boolean}>}
   */
  async send({ to, subject, htmlContent, textContent, replyTo, tags }) {
    const content = [];
    // SendGrid requires content parts ordered text/plain before text/html.
    if (textContent) content.push({ type: 'text/plain', value: textContent });
    content.push({ type: 'text/html', value: htmlContent });

    const body = {
      personalizations: [{ to: [{ email: to }] }],
      from: { email: this.senderEmail, name: this.senderName },
      subject,
      content,
    };

    if (replyTo) body.reply_to = { email: replyTo };
    if (tags && tags.length > 0) body.categories = tags.slice(0, 10);

    const response = await fetch(SENDGRID_API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    // SendGrid returns 202 Accepted with an empty body on success.
    if (!response.ok) {
      let detail = `HTTP ${response.status}`;
      try {
        const errorData = await response.json();
        if (errorData && Array.isArray(errorData.errors)) {
          detail = errorData.errors.map((e) => e.message).join('; ');
        }
      } catch (e) {
        /* empty or non-JSON error body */
      }
      throw new Error(`SendGrid API error (${response.status}): ${detail}`);
    }

    // The message id is returned in the X-Message-Id response header.
    const messageId = response.headers.get('x-message-id') || null;
    logger.info('Email sent via SendGrid', { messageId, to });
    return { messageId, accepted: true };
  }

  /**
   * Send several emails, isolating per-message failures.
   * @param {Object[]} messages
   * @returns {Promise<Array<{messageId: string|null, accepted: boolean, error?: string}>>}
   */
  async sendBatch(messages) {
    const results = await Promise.all(
      messages.map(async (msg) => {
        try {
          return await this.send(msg);
        } catch (error) {
          logger.warn('Batch email failed', { to: msg.to, error: error.message });
          return { messageId: null, accepted: false, error: error.message };
        }
      }),
    );
    return results;
  }
}

module.exports = SendGridProvider;
