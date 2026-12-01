export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.NEXT_PHASE === 'phase-production-build') return;
  if (!process.env.DATABASE_URL || !process.env.REFLECT_OUTBOX_FUNCTION_ARN) return;
  const { ensureOutboxSchedule } = await import('./server/scheduler');
  void ensureOutboxSchedule();
}
