import type { Metadata } from 'next';
import Link from 'next/link';
import { Lock } from 'lucide-react';
import { getProjectNameForMetadata } from '@/lib/metadata/project-name';
import { getTourWorkspaceData } from '@/app/actions/tour-projects';
import TourEditor from './tour-editor';

interface TourPageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ name?: string }>;
}

/** Title the browser tab after the project rather than the product. */
export async function generateMetadata({ params, searchParams }: TourPageProps): Promise<Metadata> {
  const [{ id }, { name }] = await Promise.all([params, searchParams]);
  const projectName =
    (await getProjectNameForMetadata('tour_projects', id)) ??
    (name ? decodeURIComponent(name) : null);

  return projectName ? { title: projectName } : {};
}

export default async function TourProjectPage({ params, searchParams }: TourPageProps) {
  const [{ id }, { name }] = await Promise.all([params, searchParams]);

  // getTourWorkspaceData now refuses a tour the user has not been given, so a
  // stale link has to be answered with a sentence rather than a crash. Matches
  // how the website workspace turns the same situation away.
  let initialData;
  try {
    initialData = await getTourWorkspaceData(id);
  } catch {
    return (
      <div className="flex h-screen items-center justify-center bg-background p-6">
        <div className="max-w-sm text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-muted">
            <Lock className="h-5 w-5 text-muted-foreground" />
          </div>
          <h1 className="mb-2 text-lg font-semibold">You don&apos;t have access to this tour</h1>
          <p className="text-sm text-muted-foreground">
            Ask an admin to give you access, or open it from your own tour list.
          </p>
          <Link
            href="/tours"
            className="mt-6 inline-flex h-10 items-center justify-center rounded-lg bg-primary px-5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Back to tours
          </Link>
        </div>
      </div>
    );
  }

  return (
    <TourEditor
      projectId={id}
      initialData={initialData}
      fallbackName={name ? decodeURIComponent(name) : undefined}
    />
  );
}
