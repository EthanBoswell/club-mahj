import { notFound, redirect } from "next/navigation";
import { getUser } from "@/lib/data";

/**
 * For admin pages and actions. Signed-out visitors go to sign in; signed-in people who are not
 * admins get a 404, so the admin area doesn't advertise itself.
 */
export async function requireAdmin(returnTo = "/admin") {
  const user = await getUser();
  if (!user) redirect(`/signin?returnTo=${encodeURIComponent(returnTo)}`);
  if (!user.profile?.is_admin) notFound();
  return user;
}
