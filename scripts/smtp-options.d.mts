export function smtpOptions(
  url: string,
  env?: Record<string, string | undefined>
): { pool: boolean; maxConnections: number; maxMessages: number; connectionTimeout: number; greetingTimeout: number; socketTimeout: number; requireTLS: boolean };
