import { schedule, type ScheduledTask } from 'node-cron';
import type { BillProvider } from './types.js';
import { BillError } from './types.js';

export interface MonitorConfig {
  provider: BillProvider;
  consumerNo: string;
  mobile: string;
  webhookUrl: string;
  /** Cron expression. Default: every 30 mins on 19th–26th */
  schedule?: string;
  /** Smart meter reading to compare against (fetched from HA at notification time) */
  smartMeterWebhookUrl?: string;
}

interface NotifiedBill {
  billNumber: string;
  billMonth: string;
  notifiedAt: string;
}

export function startMonitor(config: MonitorConfig): ScheduledTask {
  const expr = config.schedule || '*/30 * 19-26 * *';
  let lastNotified: NotifiedBill | null = null;

  const task = schedule(expr, async () => {
    const now = new Date();
    const billMonth = `${String(now.getMonth() + 1).padStart(2, '0')}${now.getFullYear()}`;

    if (lastNotified?.billMonth === billMonth) {
      console.log(`[monitor] Already notified for ${billMonth}, skipping.`);
      return;
    }

    console.log(`[monitor] Checking for bill ${billMonth}...`);

    try {
      const bill = await config.provider.fetchBill({
        serviceNumber: config.consumerNo,
        mobile: config.mobile,
        billMonth,
      });

      console.log(`[monitor] Bill found: ${bill.billNumber}, amount: ${bill.amountDue}`);

      lastNotified = {
        billNumber: bill.billNumber ?? 'unknown',
        billMonth,
        notifiedAt: new Date().toISOString(),
      };

      await sendWebhook(config.webhookUrl, {
        event: 'tneb_bill_generated',
        bill,
        billMonth,
        detectedAt: new Date().toISOString(),
      });

      console.log(`[monitor] Webhook sent to HA.`);
    } catch (e) {
      if (e instanceof BillError && e.code === 'bill_not_found') {
        console.log(`[monitor] No bill yet for ${billMonth}.`);
      } else {
        console.error(`[monitor] Error checking bill:`, (e as Error).message);
      }
    }
  });

  console.log(`[monitor] Scheduled: "${expr}" for consumer ${config.consumerNo}`);
  return task;
}

async function sendWebhook(url: string, payload: unknown): Promise<void> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      console.error(`[monitor] Webhook returned ${res.status}: ${await res.text()}`);
    }
  } catch (e) {
    console.error(`[monitor] Webhook failed:`, (e as Error).message);
  }
}
