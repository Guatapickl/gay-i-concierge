import type { Metadata } from 'next';
export const metadata: Metadata = { title: 'Pick your dates', description: 'Mark the days that work for you for the next club meeting.', robots: { index: false, follow: false } };
export default function Layout({ children }: { children: React.ReactNode }) { return children; }
