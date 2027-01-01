import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { actorFromToken } from '@/server/session';
import { setupIsOpen } from '@/server/auth';
import Login from './form';

export const dynamic = 'force-dynamic';

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function LoginPage({ searchParams }: Props) {
  const { token, oobCode } = await searchParams;
  const session = (await cookies()).get('lattice_session')?.value;
  // A link from an email keeps its own step, also for somebody who is signed in.
  if (!token && !oobCode && session && await actorFromToken(session).then(() => true, () => false)) redirect('/');
  return <Login setupOpen={await setupIsOpen().catch(() => false)} />;
}
