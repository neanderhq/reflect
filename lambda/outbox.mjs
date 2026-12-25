export async function handler(event) {
  if (typeof event?.proof !== 'string' || !/^[0-9a-f]{64}$/.test(event.proof)) {
    throw new Error('Neander Performance Reviews outbox proof is invalid');
  }
  if (!process.env.REFLECT_JOBS_URL) throw new Error('Reflect outbox origin is unavailable');
  const response = await fetch(process.env.REFLECT_JOBS_URL, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + event.proof },
    redirect: 'error',
    signal: AbortSignal.timeout(25000),
  });
  if (!response.ok) throw new Error('Reflect outbox could not dispatch (' + response.status + ')');
}
