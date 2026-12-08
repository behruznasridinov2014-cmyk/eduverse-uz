export type PlanInfo = { plan: "free" | "pilot" | "pro"; until: Date | null; pro: boolean };
const OPEN: PlanInfo = { plan: "pro", until: null, pro: true };

/**
 * Every section is open to every school (owner's decision, 8 Dec 2026): EDUVERSE agrees the price with the
 * director by phone, so the platform has no plans, payment deadlines or locked sections any more.
 * The old columns (plan, plan_until) stay in the database untouched.
 */
export function planIsPro(_plan: string, _until: Date | null): boolean {
  return true;
}

export async function schoolPlan(schoolId: string): Promise<PlanInfo> {
  void schoolId;
  return OPEN;
}

/** Kept for callers: everything is open. */
export async function userPlan(userId: string, role: string): Promise<PlanInfo> {
  void userId; void role;
  return OPEN;
}
