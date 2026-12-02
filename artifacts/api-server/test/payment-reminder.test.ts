import test from "node:test";
import assert from "node:assert/strict";

const { billingSummary, nextDue, paymentReminder } = await import("../src/lib/billing.ts");

const bill = (today: string, payments: Array<{ amount: number; month: string }>) => {
  const fee = 1000;
  return { monthlyFee: fee, currency: "UZS", billingDay: 10, payments, ...nextDue(10, today), ...billingSummary(fee, "2026-11", payments, 10, today) };
};

test("payment reminder: only the school's deadline", () => {
  // Paid November, December deadline is the 10th.
  assert.equal(paymentReminder(bill("2026-12-01", [{ amount: 1000, month: "2026-11" }]), "2026-12-01"), null);
  const soon = paymentReminder(bill("2026-12-06", [{ amount: 1000, month: "2026-11" }]), "2026-12-06");
  assert.equal(soon?.stage, "soon");
  assert.equal(soon?.stage === "soon" && soon.daysToDue, 4);
  // Paid December ahead: no reminder.
  assert.equal(paymentReminder(bill("2026-12-06", [{ amount: 1000, month: "2026-11" }, { amount: 1000, month: "2026-12" }]), "2026-12-06"), null);
  // Deadline passed and December not paid.
  const late = paymentReminder(bill("2026-12-13", [{ amount: 1000, month: "2026-11" }]), "2026-12-13");
  assert.equal(late?.stage, "overdue");
  assert.equal(late?.stage === "overdue" && late.dueDate, "2026-12-10");
  assert.equal(late?.stage === "overdue" && late.daysLate, 3);
  // No sum set: nothing.
  assert.equal(paymentReminder({ ...bill("2026-12-13", []), monthlyFee: 0 }, "2026-12-13"), null);
});
