import { describe, expect, it } from 'vitest';
import { reminderText, statementText, waLink, waNumber } from '@/lib/collect';

describe('cobros por WhatsApp', () => {
  it('número colombiano', () => {
    expect(waNumber('300 123 4567')).toBe('573001234567');
    expect(waNumber('+57 300-123-4567')).toBe('573001234567');
    expect(waNumber('6012345')).toBe('');
    expect(waLink('3001234567', 'Hola a')).toBe('https://wa.me/573001234567?text=Hola%20a');
  });
  it('recordatorio vencido con saldo', () => {
    const t = reminderText({ customer: 'Ana Ruiz', business: 'Moranta', today: '2026-12-22', payInfo: 'Nequi 300',
      inv: { number: 'A0001', issue_date: '2026-12-01', due_date: '2026-12-20', total: 80000, paid: 10000 } });
    expect(t).toContain('Hola Ana');
    expect(t).toContain('$ 70.000');
    expect(t).toContain('hace 2 días');
    expect(t).toContain('Nequi 300');
  });
  it('estado de cuenta', () => {
    const t = statementText({ customer: 'Ana', business: 'M', today: '2026-12-22', invoices: [
      { number: 'A1', issue_date: '2026-11-01', due_date: '2026-12-01', total: 50000, paid: 0 },
      { number: 'A2', issue_date: '2026-12-10', due_date: '2027-01-10', total: 30000, paid: 30000 },
      { number: 'A3', issue_date: '2026-12-15', due_date: '2027-01-15', total: 20000, paid: 5000 },
    ] });
    expect(t).toContain('A1 del 01/11/2026: $ 50.000 (vencida)');
    expect(t).not.toContain('A2');
    expect(t).toContain('Total pendiente: $ 65.000');
  });
});
