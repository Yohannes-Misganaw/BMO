import { createTransport, type Transporter } from "nodemailer";
import type { Config } from "../../config.js";

export type Mail = { to: string; subject: string; text: string };

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

export class SmtpMailer implements Mailer {
  private readonly transport: Transporter;

  constructor(
    smtpUrl: string,
    private readonly from: string,
  ) {
    this.transport = createTransport(smtpUrl);
  }

  async send(mail: Mail): Promise<void> {
    await this.transport.sendMail({ from: this.from, ...mail });
  }
}

export class ConsoleMailer implements Mailer {
  async send(mail: Mail): Promise<void> {
    console.log(`Email to ${mail.to}\nSubject: ${mail.subject}\n\n${mail.text}`);
  }
}

export class UnconfiguredMailer implements Mailer {
  async send(): Promise<void> {
    throw new Error("SMTP_URL is not set, so email cannot be sent");
  }
}

export function createMailer(config: Config): Mailer {
  if (config.SMTP_URL) return new SmtpMailer(config.SMTP_URL, config.MAIL_FROM);
  return config.NODE_ENV === "production" ? new UnconfiguredMailer() : new ConsoleMailer();
}
