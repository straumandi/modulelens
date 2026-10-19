import { formatMoney } from '@/lib/money';
import { parseAmount } from './lib/amount';
import { label } from '@modulelens/example-kit';
import { join } from 'node:path';

// TypeScript knows this alias. Direct Node execution does not.
export const receipt = label(formatMoney(parseAmount('42.00')));
export const receiptPath = join('receipts', 'latest.txt');
