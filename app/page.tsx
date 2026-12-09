import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import Workspace from '@/components/workspace';

export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  // Send signed-out visitors to sign in before the workspace requests its data.
  if (!(await cookies()).get('lattice_session')) {
    const query = new URLSearchParams(Object.entries(await searchParams).flatMap(([key, value]) => (Array.isArray(value) ? value : value === undefined ? [] : [value]).map(item => [key, item]))).toString();
    redirect(query ? '/login?next=' + encodeURIComponent('/?' + query) : '/login');
  }
  return <Workspace />;
}
