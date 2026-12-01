import { CreateScheduleCommand, GetScheduleCommand, SchedulerClient, UpdateScheduleCommand } from '@aws-sdk/client-scheduler';
import { digest } from './session';

const scheduleName = 'reflect-outbox';
export function outboxProof() {
  const secret = process.env.SCHEDULER_SECRET;
  return secret && secret.length >= 24 ? digest('reflect:outbox:' + secret) : undefined;
}

type Setup = 'unconfigured' | 'scheduled' | 'unconfirmed';
let reconciliation: Promise<Setup> | undefined;

export function ensureOutboxSchedule(): Promise<Setup> {
  if (reconciliation) return reconciliation;
  const group = process.env.AWS_SCHEDULER_GROUP;
  const role = process.env.AWS_SCHEDULER_EXECUTION_ROLE_ARN;
  const target = process.env.REFLECT_OUTBOX_FUNCTION_ARN;
  const proof = outboxProof();
  if (!process.env.AWS_REGION || !group || !role || !target || !proof) return Promise.resolve('unconfigured');

  reconciliation = (async ()=>{
    const scheduler = new SchedulerClient({maxAttempts:2});
    const input = {
      Name:scheduleName, GroupName:group, State:'ENABLED' as const, ScheduleExpression:'rate(1 minute)',
      FlexibleTimeWindow:{Mode:'OFF' as const},
      Target:{
        Arn:target, RoleArn:role, Input:JSON.stringify({proof}),
        RetryPolicy:{MaximumEventAgeInSeconds:60,MaximumRetryAttempts:0},
      },
    };
    const options = () => ({abortSignal:AbortSignal.timeout(5000)});
    try {
      const current = await scheduler.send(new GetScheduleCommand({Name:scheduleName,GroupName:group}),options()).catch(error=>{
        if (error?.name === 'ResourceNotFoundException') return undefined;
        throw error;
      });
      if (current?.Target?.Arn === target && current.Target.RoleArn === role && current.Target.Input === input.Target.Input &&
          current.State === input.State && current.ScheduleExpression === input.ScheduleExpression) return 'scheduled';
      if (current) await scheduler.send(new UpdateScheduleCommand(input),options());
      else await scheduler.send(new CreateScheduleCommand(input), options()).catch(async error=>{
        if (error?.name !== 'ConflictException') throw error;
        await scheduler.send(new UpdateScheduleCommand(input),options());
      });
      return 'scheduled';
    } catch {
      console.warn('Reflect outbox scheduling could not be confirmed');
      return 'unconfirmed';
    } finally {
      scheduler.destroy();
    }
  })();
  const pending = reconciliation;
  void pending.then(status => { if (status !== 'scheduled' && pending === reconciliation) reconciliation = undefined; });
  return pending;
}
