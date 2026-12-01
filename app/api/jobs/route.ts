import { NextRequest } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { digest } from '@/server/session';
import { requireThat } from '@/server/model';
import { runOutbox,configuredMail } from '@/server/notifications';
import { outboxProof } from '@/server/scheduler';
import { response,failure } from '@/server/http';
export const runtime='nodejs';

export async function POST(request:NextRequest) {
  try {
    const proof = outboxProof();
    const header = request.headers.get('authorization') ?? '';
    requireThat(proof && timingSafeEqual(Buffer.from(digest('Bearer ' + proof)),Buffer.from(digest(header))),'FORBIDDEN',403);
    return response(await runOutbox(configuredMail()));
  } catch (error) {
    return failure(error);
  }
}
