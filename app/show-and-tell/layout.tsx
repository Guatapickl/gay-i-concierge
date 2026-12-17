import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getServerUser } from '@/lib/firebase/session';

export const metadata: Metadata = { title: 'Show and tell', description: 'What Gay I Club members are building, reading and trying.', alternates: { canonical: 'https://gayiclub.com/show-and-tell' }, robots: { index: false, follow: false } };

export default async function Layout({ children }: { children: React.ReactNode }) {
  if (!await getServerUser()) redirect('/auth/sign-in?next=/show-and-tell');
  return children;
}
