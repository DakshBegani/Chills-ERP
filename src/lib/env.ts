function optional(name: string) {
  const value = process.env[name]?.trim();
  return value || undefined;
}

export const serverEnv = {
  smsProvider: optional("SMS_PROVIDER")?.toLowerCase(),
  twilioAccountSid: optional("TWILIO_ACCOUNT_SID"),
  twilioAuthToken: optional("TWILIO_AUTH_TOKEN"),
  twilioFromNumber: optional("TWILIO_FROM_NUMBER"),
  twilioApiBaseUrl: optional("TWILIO_API_BASE_URL") ?? "https://api.twilio.com",
  msg91AuthKey: optional("MSG91_AUTH_KEY"),
  msg91SenderId: optional("MSG91_SENDER_ID"),
  msg91Route: optional("MSG91_ROUTE") ?? "4",
  msg91Country: optional("MSG91_COUNTRY") ?? "91",
  msg91ApiUrl: optional("MSG91_API_URL") ?? "https://control.msg91.com/api/sendhttp.php"
} as const;
