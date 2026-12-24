import { PDFParse } from 'pdf-parse';
import { BillError, type Bill, type BillProvider, type BillRequest } from '../types.js';
import { parseAmount, parseDate, text } from '../util.js';

const BASE = 'https://www.tnebnet.org/awp/einvoice';
const TIMEOUT_MS = 15_000;

interface Session {
  cookie: string;
  viewState: string;
  execution: string;
}

async function getSession(): Promise<Session> {
  const first = await fetch(BASE, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });

  let cookie = '';
  const setCookies = first.headers.getSetCookie?.() ?? [];
  for (const c of setCookies) {
    const m = c.match(/^(JSESSIONID=[^;]+)/);
    if (m) { cookie = m[1]; break; }
  }
  if (!cookie) {
    const raw = first.headers.get('set-cookie') ?? '';
    const m = raw.match(/JSESSIONID=([^;]+)/);
    if (m) cookie = `JSESSIONID=${m[1]}`;
  }
  if (!cookie) throw new BillError('provider_unavailable', 'Could not get a TNEB session cookie.');

  const location = first.headers.get('location');
  if (!location) throw new BillError('provider_unavailable', 'TNEB did not redirect to an execution URL.');

  const pageUrl = location.startsWith('http') ? location : `https://www.tnebnet.org${location}`;
  const pageRes = await fetch(pageUrl, {
    headers: { 'Cookie': cookie },
    redirect: 'follow',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const html = await pageRes.text();
  return parseSession(html, cookie);
}

function parseSession(html: string, cookie: string): Session {
  const vsMatch = html.match(/name="javax\.faces\.ViewState"[^>]*value="([^"]+)"/);
  const exMatch = html.match(/execution=([^"&]+)/);
  if (!vsMatch || !exMatch) throw new BillError('provider_unavailable', 'Could not parse TNEB page.');
  return { cookie, viewState: vsMatch[1], execution: exMatch[1] };
}

function currentBillMonth(): string {
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = String(now.getFullYear());
  return `${mm}${yyyy}`;
}

function previousBillMonth(): string {
  const now = new Date();
  now.setMonth(now.getMonth() - 1);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = String(now.getFullYear());
  return `${mm}${yyyy}`;
}

async function fetchInvoicePdf(
  session: Session,
  serviceNumber: string,
  mobile: string,
  billMonth: string,
): Promise<Buffer | string> {
  const body = new URLSearchParams({
    'einvoice': 'einvoice',
    'einvoice:consumer': serviceNumber,
    'einvoice:receipt': mobile,
    'einvoice:transaction': billMonth,
    'javax.faces.ViewState': session.viewState,
    'einvoice:tt2': '',
  });

  const res = await fetch(`${BASE}?execution=${session.execution}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Cookie': session.cookie,
    },
    body: body.toString(),
    redirect: 'follow',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  const ct = res.headers.get('content-type') ?? '';

  if (ct.includes('application/pdf')) {
    const ab = await res.arrayBuffer();
    return Buffer.from(ab);
  }

  const html = await res.text();

  const errorMatch = html.match(/message-error-detail">([^<]+)/);
  if (errorMatch) {
    const msg = errorMatch[1].trim();
    if (/consumer/i.test(msg)) throw new BillError('invalid_request', msg);
    if (/mobile/i.test(msg)) throw new BillError('invalid_request', msg);
    if (/no record|not found|not available/i.test(msg)) throw new BillError('bill_not_found', msg);
    throw new BillError('provider_error', msg);
  }

  const anyError = html.match(/ui-messages-error[^>]*>[\s\S]*?<span[^>]*>([^<]+)/);
  if (anyError) throw new BillError('provider_error', anyError[1].trim());

  throw new BillError('bill_not_found', 'No invoice found for the given consumer number and bill month.');
}

function parsePdfToBill(pdfText: string, serviceNumber: string): Bill {
  let customerName: string | null = null;
  let amountDue: number | null = null;
  let billDate: string | null = null;
  let dueDate: string | null = null;
  let billNumber: string | null = null;
  let billPeriod: string | null = null;
  const extra: Record<string, string> = {};

  // "Name/Address & GST of the Consumer\nM.JOTHEESWARI\n89/1,..."
  const nameBlock = pdfText.match(/Name\/Address[^\n]*Consumer\s*\n([^\n]+)/i);
  if (nameBlock) customerName = text(nameBlock[1]);

  // "Bill Amount Rs.3,910/-"
  const billAmt = pdfText.match(/Bill\s+Amount\s+Rs\.?([\d,]+)/i);
  if (billAmt) amountDue = parseAmount(billAmt[1]);

  // Fallback: "Net Payable Amt (a+b+c+d+e-f+g) 3,910.00"
  if (amountDue === null) {
    const netPay = pdfText.match(/Net\s+Payable\s+Amt[^)]*\)\s*([\d,]+(?:\.\d+)?)/i);
    if (netPay) amountDue = parseAmount(netPay[1]);
  }

  // "Invoice No: L450261289740106 / Date: 23/12/2026"
  const invoiceLine = pdfText.match(/Invoice\s+No:\s*(\S+)\s*\/\s*Date:\s*(\S+)/i);
  if (invoiceLine) {
    billNumber = text(invoiceLine[1]);
    billDate = parseDate(invoiceLine[2]);
  }

  // "Due Date\n12/01/2027" or "Due Date 12/01/2027"
  const dueDateMatch = pdfText.match(/Due\s+Date\s*\n?\s*(\d{1,2}\/\d{1,2}\/\d{4})/i);
  if (dueDateMatch) dueDate = parseDate(dueDateMatch[1]);

  // "Bill Period 22/10/2026-\n23/12/2026" or "Bill Period 22/10/2026-23/12/2026"
  const periodMatch = pdfText.match(/Bill\s+Period\s+(\d{1,2}\/\d{1,2}\/\d{4})\s*-\s*\n?\s*(\d{1,2}\/\d{1,2}\/\d{4})/i);
  if (periodMatch) billPeriod = `${periodMatch[1]} - ${periodMatch[2]}`;

  // "Tariff Applied LA1A"
  const tariffMatch = pdfText.match(/Tariff\s+Applied\s+(\S+)/i);
  if (tariffMatch) extra['tariff'] = tariffMatch[1];

  // "Sanctioned Load 4.0 KW"
  const loadMatch = pdfText.match(/Sanctioned\s+Load\s+([\d.]+\s*KW)/i);
  if (loadMatch) extra['sanctionedLoad'] = loadMatch[1];

  // "Meter No: 6527284"
  const meterMatch = pdfText.match(/Meter\s+No:\s*(\d+)/i);
  if (meterMatch) extra['meterNumber'] = meterMatch[1];

  // "Phase 3 phase"
  const phaseMatch = pdfText.match(/Phase\s+([\d]+\s*phase)/i);
  if (phaseMatch) extra['phase'] = phaseMatch[1];

  // Consumption from the reading table: "MF Consumption ... READING 19862.0 19153.0 1 709.0"
  const readingMatch = pdfText.match(/READING\s+([\d.]+)\s+([\d.]+)\s+\d+\s+([\d.]+)/);
  if (readingMatch) {
    extra['finalReading'] = readingMatch[1];
    extra['initialReading'] = readingMatch[2];
    extra['unitsConsumed'] = readingMatch[3];
  }

  // "Section GANDHIGRAM"
  const sectionMatch = pdfText.match(/Section\s+(\S+)/i);
  if (sectionMatch) extra['section'] = sectionMatch[1];

  // "Circle DINDIGUL"
  const circleMatch = pdfText.match(/Circle\s+(\S+)/i);
  if (circleMatch) extra['circle'] = circleMatch[1];

  // "Billing Cycle Bi-Monthly"
  const cycleMatch = pdfText.match(/Billing\s+Cycle\s+(\S+)/i);
  if (cycleMatch) extra['billingCycle'] = cycleMatch[1];

  // "Energy Charges ... 4762.70"
  const energyMatch = pdfText.match(/Energy\s+Charges\s+\d+\s+\d+\s+([\d,.]+)\s+([\d,.]+)/i);
  if (energyMatch) extra['energyCharges'] = energyMatch[1];

  // "Govt Subsidy ... -852.65"
  const subsidyMatch = pdfText.match(/Govt\s+Subsidy\s+\d+\s+\d+\s+(-?[\d,.]+)/i);
  if (subsidyMatch) extra['govtSubsidy'] = subsidyMatch[1];

  // "Supply Type Regular"
  const supplyMatch = pdfText.match(/Supply\s+Type\s+(\S+)/i);
  if (supplyMatch) extra['supplyType'] = supplyMatch[1];

  const status = amountDue !== null && amountDue > 0 ? 'due' : 'no_bill_due';

  return {
    status,
    serviceNumber,
    customerName,
    amountDue,
    currency: 'INR',
    billDate,
    dueDate,
    billNumber,
    billPeriod,
    extra,
  };
}

export function tnebProvider(): BillProvider {
  return {
    name: 'tneb',
    async fetchBill(req: BillRequest): Promise<Bill> {
      if (!req.mobile) throw new BillError('invalid_request', 'TNEB provider requires a registered mobile number.');

      let session: Session;
      try {
        session = await getSession();
      } catch (e) {
        if (e instanceof BillError) throw e;
        throw new BillError('provider_unavailable', 'Could not reach TNEB servers.');
      }

      const billMonth = req.billMonth || currentBillMonth();

      let result: Buffer | string;
      try {
        result = await fetchInvoicePdf(session, req.serviceNumber, req.mobile, billMonth);
      } catch (e) {
        if (e instanceof BillError) {
          if (e.code === 'bill_not_found' && billMonth === currentBillMonth()) {
            const prevSession = await getSession();
            result = await fetchInvoicePdf(prevSession, req.serviceNumber, req.mobile, previousBillMonth());
          } else {
            throw e;
          }
        } else {
          throw new BillError('provider_unavailable', 'Failed to fetch invoice from TNEB.');
        }
      }

      if (typeof result === 'string') {
        throw new BillError('provider_error', 'Unexpected text response from TNEB.');
      }

      const parser = new PDFParse({ data: result });
      const parsed = await parser.getText();
      await parser.destroy();
      return parsePdfToBill(parsed.text, req.serviceNumber);
    },
  };
}
