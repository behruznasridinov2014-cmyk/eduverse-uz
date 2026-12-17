import { useEffect, useState } from 'react';
import { customFetch } from '@workspace/api-client-react';
import { loadSchoolCourse, type BookPlan } from './school-course';

/*
 * Reads the school's books by itself. The director only adds a PDF: the plan starts at once
 * (lessons a week from the timetable, quarters from the school calendar) and goes on in short
 * steps while the director has any page of the site open, not only «Textbooks».
 * One book at a time; a book that keeps failing is left until the next visit.
 */

export type RunState = { bookId: string; status: string; done: number; total: number } | null;

let current: RunState = null;
let running = false;
let schoolOf = '';
const gaveUp = new Set<string>();
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const set = (next: RunState) => { current = next; changed(); };

/** Starts the plan of a freshly added book and lets the runner read it. */
export async function startBookPlan(schoolId: string, bookId: string, lessonsPerWeek?: number): Promise<void> {
  await customFetch(`/api/schools/${schoolId}/books/${bookId}/plan`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(lessonsPerWeek ? { lessonsPerWeek } : {}) });
  gaveUp.delete(bookId);
  void runPlans(schoolId, true);
}

/** Goes through the school's unfinished plans one by one. Safe to call many times. */
export async function runPlans(schoolId: string, retryFailed = false): Promise<void> {
  if (retryFailed) gaveUp.clear();
  schoolOf = schoolId;
  if (running) return;
  running = true;
  try {
    for (let round = 0; round < 50 && schoolOf === schoolId; round += 1) {
      let data: { plans: BookPlan[]; canBuild: boolean };
      try { data = await customFetch(`/api/schools/${schoolId}/book-plans`, { method: 'GET' }); } catch { return; }
      if (!data.canBuild) return;
      // A plan that failed before waits for the director's «Continue» (no reading the same bad file each visit).
      const plan = data.plans.find((item) => item.status !== 'ready' && (item.status !== 'failed' || retryFailed) && !gaveUp.has(item.bookId));
      if (!plan) return;
      await readBook(schoolId, plan);
    }
  } finally {
    running = false;
    set(null);
    void loadSchoolCourse(schoolId, true);
  }
}

async function readBook(schoolId: string, plan: BookPlan): Promise<void> {
  let status: string = plan.status;
  let done = plan.topics.filter((topic) => topic.ready).length;
  let total = plan.topics.length;
  let fails = 0;
  set({ bookId: plan.bookId, status, done, total });
  while (status !== 'ready' && schoolOf === schoolId) {
    try {
      const step = await customFetch<{ status: string; done: number; total: number }>(`/api/schools/${schoolId}/books/${plan.bookId}/plan/step`, { method: 'POST' });
      ({ status, done, total } = step);
      fails = 0;
      set({ bookId: plan.bookId, status, done, total });
      // New topics appear in lessons while the rest is still being read.
      if (done > 0 && done % 9 < 3) void loadSchoolCourse(schoolId, true);
    } catch (error) {
      // Another book than the director said: nothing to retry, the director decides.
      if ((error as { status?: number })?.status === 422) { gaveUp.add(plan.bookId); return; }
      // Today's reading allowance is used up: the book goes on by itself on a later visit.
      if ((error as { status?: number })?.status === 429) { gaveUp.add(plan.bookId); void loadSchoolCourse(schoolId, true); return; }
      // The reader is often overloaded for a few minutes: wait longer each time, quietly.
      fails += 1;
      if (fails >= 8) { gaveUp.add(plan.bookId); return; }
      await wait(Math.min(90000, 6000 * 2 ** (fails - 1)));
    }
  }
}

/** What the runner reads now (null when idle). */
export function usePlanRunner(): RunState {
  const [, setVersion] = useState(0);
  useEffect(() => {
    const listener = () => setVersion((value) => value + 1);
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, []);
  return current;
}

/** For the director and deputy: keep reading the school's books in the background. */
export function useBookPlanRunner(schoolId: string | undefined, enabled: boolean): void {
  useEffect(() => {
    if (!schoolId || !enabled) return;
    const timer = window.setTimeout(() => void runPlans(schoolId), 4000);
    return () => window.clearTimeout(timer);
  }, [schoolId, enabled]);
}
