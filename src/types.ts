export interface BillRequest {
  /** Digits only */
  serviceNumber: string;
  /** 10-digit registered mobile number */
  mobile?: string;
  /** MMYYYY format; TNEB provider uses this to pick the bill month (defaults to current) */
  billMonth?: string;
}

export interface Bill {
  status: 'due' | 'no_bill_due';
  serviceNumber: string;
  customerName: string | null;
  amountDue: number | null;
  currency: 'INR';
  /** yyyy-mm-dd when the provider's date is recognised, otherwise its own text */
  billDate: string | null;
  dueDate: string | null;
  billNumber: string | null;
  billPeriod: string | null;
  /** Any other named values the provider sent */
  extra: Record<string, string>;
}

export interface BillProvider {
  readonly name: string;
  fetchBill(req: BillRequest): Promise<Bill>;
}

export type ErrorCode =
  | 'invalid_request'
  | 'unauthorized'
  | 'bill_not_found'
  | 'provider_unavailable'
  | 'provider_error';

const HTTP_STATUS: Record<ErrorCode, number> = {
  invalid_request: 400,
  unauthorized: 401,
  bill_not_found: 404,
  provider_unavailable: 503,
  provider_error: 502,
};

export class BillError extends Error {
  readonly httpStatus: number;
  constructor(readonly code: ErrorCode, message: string) {
    super(message);
    this.httpStatus = HTTP_STATUS[code];
  }
}
