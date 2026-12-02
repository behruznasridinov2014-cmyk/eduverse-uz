/** Money and deadlines of the school's payment to EDUVERSE (pure functions, no database). */
export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split("-").map(Number) as [number, number];
  const [ty, tm] = to.split("-").map(Number) as [number, number];
  while ((y < ty || (y === ty && m <= tm)) && out.length < 240) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1; if (m > 12) { m = 1; y += 1; }
  }
  return out;
}
/** Today in Tashkent: "YYYY-MM-DD". */
export const tashkentToday = () => new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
/** The month before "YYYY-MM". */
function previousMonth(month: string): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}
/** The next payment day and how many days are left (0 = today). */
export function nextDue(billingDay: number, today = tashkentToday()) {
  const day = Math.min(28, Math.max(1, Math.round(billingDay) || 1));
  const [y, m, d] = today.split("-").map(Number) as [number, number, number];
  const due = d <= day ? new Date(Date.UTC(y, m - 1, day)) : new Date(Date.UTC(y, m, day));
  const dueDate = due.toISOString().slice(0, 10);
  return { nextDue: dueDate, daysToDue: Math.round((due.getTime() - Date.UTC(y, m - 1, d)) / 86400000) };
}
/** Months charged so far (a month counts from its payment day), what was paid for each, and the debt. */
export function billingSummary(monthlyFee: number, billingStart: string | null, payments: Array<{ amount: number; month: string }>, billingDay = 1, today = tashkentToday()) {
  const lastMonth = Number(today.slice(8, 10)) >= Math.min(28, Math.max(1, billingDay)) ? today.slice(0, 7) : previousMonth(today.slice(0, 7));
  const months = monthlyFee > 0 && billingStart && MONTH_RE.test(billingStart) && billingStart <= lastMonth ? monthsBetween(billingStart, lastMonth) : [];
  const paidBy = new Map<string, number>();
  for (const payment of payments) paidBy.set(payment.month, (paidBy.get(payment.month) ?? 0) + payment.amount);
  const rows = months.map((month) => ({ month, due: monthlyFee, paid: paidBy.get(month) ?? 0 }));
  const charged = months.length * monthlyFee;
  const paid = payments.reduce((total, payment) => total + payment.amount, 0);
  const debt = Math.max(0, charged - paid);
  return { months: rows, charged, paid, debt, monthsOwed: monthlyFee > 0 ? Math.ceil(debt / monthlyFee) : 0 };
}

/** Days before the deadline when the director starts to be reminded. */
export const REMIND_DAYS_BEFORE = 5;

export type PaymentReminder =
  | { stage: "soon"; amount: number; currency: string; dueDate: string; daysToDue: number }
  | { stage: "overdue"; amount: number; currency: string; monthsOwed: number; dueDate: string; daysLate: number };

/**
 * What the director should be told now:
 *  - "overdue": a month whose payment day has passed is not (fully) paid — every day until it is;
 *  - "soon": the next payment day is within REMIND_DAYS_BEFORE days and that month is not paid ahead;
 *  - null: nothing to pay, or the sum is not set.
 */
export function paymentReminder(billing: { monthlyFee: number; currency: string; debt: number; monthsOwed: number; nextDue: string; daysToDue: number; months: Array<{ month: string; due: number; paid: number }>; payments: Array<{ amount: number; month: string }>; billingDay: number }, today = tashkentToday()): PaymentReminder | null {
  if (!(billing.monthlyFee > 0)) return null;
  if (billing.debt > 0) {
    // The oldest month that is not fully paid gives the missed deadline.
    const first = billing.months.find((row) => row.paid < row.due);
    const day = String(Math.min(28, Math.max(1, billing.billingDay || 1))).padStart(2, "0");
    const dueDate = first ? `${first.month}-${day}` : today;
    const daysLate = Math.max(0, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${dueDate}T00:00:00Z`)) / 86400000));
    return { stage: "overdue", amount: billing.debt, currency: billing.currency, monthsOwed: billing.monthsOwed, dueDate, daysLate };
  }
  if (billing.daysToDue <= REMIND_DAYS_BEFORE) {
    const month = billing.nextDue.slice(0, 7);
    const paidAhead = billing.payments.filter((row) => row.month === month).reduce((total, row) => total + row.amount, 0);
    if (paidAhead >= billing.monthlyFee) return null;
    return { stage: "soon", amount: billing.monthlyFee - paidAhead, currency: billing.currency, dueDate: billing.nextDue, daysToDue: billing.daysToDue };
  }
  return null;
}

/** "2026-12-02" → "2026-W49": an overdue reminder goes out once a week, not every day. */
export function isoWeek(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  const weekday = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - weekday);
  const yearStart = Date.UTC(date.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((date.getTime() - yearStart) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

export const moneyText = (value: number, currency: string) => `${value.toLocaleString("ru-RU").replace(/[\u00a0\u202f,]/g, " ")} ${currency === "USD" ? "$" : "сум"}`;

