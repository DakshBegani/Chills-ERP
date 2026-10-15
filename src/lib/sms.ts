import { LocalInvoice, invoiceDueAmount } from "@/lib/local-erp";

export type SmsSendResult = {
  provider: "twilio" | "msg91";
  messageId?: string;
};

export class SmsConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SmsConfigurationError";
  }
}

export function normalizeSmsPhone(phone: string) {
  const trimmed = phone.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("+")) return `+${trimmed.replace(/\D/g, "")}`;

  const digits = trimmed.replace(/\D/g, "");
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length > 10) return `+${digits}`;
  return digits;
}

export function buildInvoiceSms(invoice: LocalInvoice) {
  const amount = invoice.totalAmount.toLocaleString("en-IN", { maximumFractionDigits: 2 });
  const due = invoiceDueAmount(invoice).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  return `Chills ERP Invoice ${invoice.invoiceNumber}: ${invoice.partyName}, bill Rs ${amount}, balance due Rs ${due}. Thank you.`;
}

export async function sendSms(to: string, message: string): Promise<SmsSendResult> {
  const provider = process.env.SMS_PROVIDER?.toLowerCase();

  if (provider === "twilio") {
    return sendTwilioSms(to, message);
  }

  if (provider === "msg91") {
    return sendMsg91Sms(to, message);
  }

  throw new SmsConfigurationError("Set SMS_PROVIDER to twilio or msg91 before sending invoice SMS.");
}

async function sendTwilioSms(to: string, message: string): Promise<SmsSendResult> {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM_NUMBER;

  if (!accountSid || !authToken || !from) {
    throw new SmsConfigurationError("Missing TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, or TWILIO_FROM_NUMBER.");
  }

  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body: new URLSearchParams({ To: to, From: from, Body: message })
  });

  const body = (await response.json().catch(() => null)) as { sid?: string; message?: string } | null;
  if (!response.ok) {
    throw new Error(body?.message ?? "Twilio rejected the SMS request.");
  }

  return { provider: "twilio", messageId: body?.sid };
}

async function sendMsg91Sms(to: string, message: string): Promise<SmsSendResult> {
  const authKey = process.env.MSG91_AUTH_KEY;
  const senderId = process.env.MSG91_SENDER_ID;
  const route = process.env.MSG91_ROUTE ?? "4";
  const country = process.env.MSG91_COUNTRY ?? "91";

  if (!authKey || !senderId) {
    throw new SmsConfigurationError("Missing MSG91_AUTH_KEY or MSG91_SENDER_ID.");
  }

  const digits = to.replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "");
  const response = await fetch("https://control.msg91.com/api/sendhttp.php", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      authkey: authKey,
      mobiles: digits,
      message,
      sender: senderId,
      route,
      country
    })
  });

  const body = await response.text();
  if (!response.ok || body.toLowerCase().includes("error")) {
    throw new Error(body || "MSG91 rejected the SMS request.");
  }

  return { provider: "msg91", messageId: body };
}
