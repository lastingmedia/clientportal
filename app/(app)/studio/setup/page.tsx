import { redirect } from "next/navigation";

// Studio setup moved into Settings, next to the portal's other settings. Old links keep working.
export default async function OldStudioSetup({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const g = (await searchParams).google;
  redirect(typeof g === "string" ? `/settings/studio?google=${encodeURIComponent(g)}` : "/settings/studio");
}
