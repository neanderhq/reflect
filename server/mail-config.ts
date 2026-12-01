export const notConfigured = 'not delivered / provider not configured';

export function mailConfigured() {
  return Boolean(process.env.AWS_REGION && process.env.AWS_SES_CONFIGURATION_SET &&
    /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(process.env.NEANDER_EMAIL_FROM ?? ''));
}

export function schedulingConfigured() {
  return Boolean(process.env.AWS_REGION && process.env.AWS_SCHEDULER_GROUP &&
    process.env.AWS_SCHEDULER_EXECUTION_ROLE_ARN && process.env.REFLECT_OUTBOX_FUNCTION_ARN &&
    (process.env.SCHEDULER_SECRET?.length ?? 0) >= 24);
}
