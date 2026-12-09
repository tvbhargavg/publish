import crypto from "node:crypto";
import nodemailer, { type Transporter } from "nodemailer";
import { config } from "../env.js";

export interface Mailer {
  sendVerificationEmail(user: { id: number; name: string; email: string }): Promise<boolean>;
}

export function buildVerificationSignature(userId: number, email: string, expires: number): string {
  const emailHash = crypto.createHash("sha1").update(email.toLowerCase()).digest("hex");
  const payload = `${userId}:${emailHash}:${expires}`;
  return crypto.createHmac("sha256", config.sessionSecret).update(payload).digest("hex");
}

export function verifyEmailLinkParams(
  userId: number,
  email: string,
  emailHash: string,
  expiresStr: string,
  sig: string,
): boolean {
  const expires = Number.parseInt(expiresStr, 10);
  if (!Number.isFinite(expires) || expires < Math.floor(Date.now() / 1000)) {
    return false;
  }
  const expectedEmailHash = crypto.createHash("sha1").update(email.toLowerCase()).digest("hex");
  if (emailHash !== expectedEmailHash) {
    return false;
  }
  const expectedSig = buildVerificationSignature(userId, email, expires);
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function buildVerificationUrl(userId: number, email: string): string {
  const expires = Math.floor(Date.now() / 1000) + (config.mail.verificationExpireMinutes * 60);
  const hash = crypto.createHash("sha1").update(email.toLowerCase()).digest("hex");
  const sig = buildVerificationSignature(userId, email, expires);
  const url = new URL(`${config.appUrl}/verify-email`);
  url.searchParams.set("id", String(userId));
  url.searchParams.set("hash", hash);
  url.searchParams.set("expires", String(expires));
  url.searchParams.set("signature", sig);
  return url.toString();
}

export class SmtpMailer implements Mailer {
  private readonly transporter: Transporter | null;

  constructor() {
    if (!config.mail.host || config.mail.host === "smtp.example.com") {
      this.transporter = null;
      return;
    }
    this.transporter = nodemailer.createTransport({
      host: config.mail.host,
      port: config.mail.port,
      secure: config.mail.port === 465,
      auth:
        config.mail.username && config.mail.password
          ? {
              user: config.mail.username,
              pass: config.mail.password,
            }
          : undefined,
    });
  }

  async sendVerificationEmail(user: { id: number; name: string; email: string }): Promise<boolean> {
    if (!this.transporter) {
      return false;
    }
    const verifyUrl = buildVerificationUrl(user.id, user.email);
    const supportLine = config.tunnel.supportEmail
      ? `\nNeed help? Contact ${config.tunnel.supportEmail}.`
      : "";
    const text = [
      `Welcome to ${config.appName}, ${user.name}!`,
      "",
      "Please confirm this email address to start using your account:",
      verifyUrl,
      "",
      `This link expires in ${config.mail.verificationExpireMinutes} minutes. If you did not create an account, you can ignore this email.${supportLine}`,
    ].join("\n");

    const html = `
      <div style="font-family:sans-serif;line-height:1.5;color:#111827">
        <h2>Welcome to ${escapeHtml(config.appName)}!</h2>
        <p>Please confirm this email address to start using your account.</p>
        <p style="margin:24px 0">
          <a href="${escapeHtml(verifyUrl)}" style="background:#1f4fd1;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600">
            Confirm email
          </a>
        </p>
        <p style="color:#596273;font-size:13px">
          This link expires in ${config.mail.verificationExpireMinutes} minutes. If you did not create an account, you can ignore this email.
        </p>
        ${
          config.tunnel.supportEmail
            ? `<p style="color:#596273;font-size:13px">Need help? Contact ${escapeHtml(config.tunnel.supportEmail)}.</p>`
            : ""
        }
      </div>
    `;

    try {
      await this.transporter.sendMail({
        from: `"${config.mail.fromName}" <${config.mail.fromAddress}>`,
        to: user.email,
        subject: `Confirm your email for ${config.appName}`,
        text,
        html,
      });
      return true;
    } catch (err) {
      console.error("Failed to send verification email:", err);
      return false;
    }
  }
}

export class MemoryMailer implements Mailer {
  public readonly sent: Array<{ id: number; name: string; email: string; url: string }> = [];

  async sendVerificationEmail(user: { id: number; name: string; email: string }): Promise<boolean> {
    this.sent.push({
      ...user,
      url: buildVerificationUrl(user.id, user.email),
    });
    return true;
  }
}

function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
