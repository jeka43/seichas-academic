// Минимальные типы для web-push 4 (пакет без встроенных типов)
declare module "web-push" {
  export interface PushSubscription { endpoint: string; keys: { p256dh: string; auth: string } }
  export interface SendResult { statusCode: number; body: string; headers: Record<string, string> }
  export class WebPushError extends Error { statusCode: number; body: string; endpoint: string }
  export function setVapidDetails(subject: string, publicKey: string, privateKey: string): void;
  export function generateVAPIDKeys(): { publicKey: string; privateKey: string };
  export function sendNotification(
    sub: PushSubscription, payload?: string,
    options?: { TTL?: number; urgency?: "very-low" | "low" | "normal" | "high"; topic?: string },
  ): Promise<SendResult>;
}
