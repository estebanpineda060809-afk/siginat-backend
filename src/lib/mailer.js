import nodemailer from 'nodemailer';
import { env } from '../config/env.js';

let cachedTransporter = null;

function getTransporter() {
  if (!env.smtp.host || !env.smtp.user || !env.smtp.pass) {
    return null;
  }
  if (!cachedTransporter) {
    cachedTransporter = nodemailer.createTransport({
      host: env.smtp.host,
      port: env.smtp.port,
      secure: env.smtp.secure,
      auth: {
        user: env.smtp.user,
        pass: env.smtp.pass,
      },
    });
  }
  return cachedTransporter;
}

/**
 * Envia un correo usando SMTP si esta configurado.
 * Si no hay SMTP configurado (desarrollo/pruebas), registra el aviso en consola sin fallar.
 */
export async function sendMail({ to, subject, text, html }) {
  const transporter = getTransporter();
  if (!transporter) {
    console.warn(`[MAILER-DEV] SMTP no configurado. Destinatario: ${to} | Asunto: ${subject}`);
    return { delivered: false, mode: 'console' };
  }

  await transporter.sendMail({
    from: env.smtp.from,
    to,
    subject,
    text,
    html,
  });
  return { delivered: true, mode: 'smtp' };
}
