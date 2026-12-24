import type { BillProvider } from '../types.js';
import { tnebProvider } from './tneb.js';

export function createProvider(): BillProvider {
  return tnebProvider();
}
