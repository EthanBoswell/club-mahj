import Link from "next/link";
import { getUser } from "@/lib/data";
import { getSignupSettings } from "@/lib/admin/store";
import { signupOffer } from "@/lib/signup";

export default async function Nav() {
  const [user, signup] = await Promise.all([getUser(), getSignupSettings()]);
  const free = !!signupOffer(signup, new Date()).freeUntil;
  return (
    <header className="site-header">
      <div className="wrap">
        <Link href="/" className="brand">
          <span className="tile-mark" aria-hidden>發</span>
          Club Mahj
        </Link>
        <nav className="nav" aria-label="Main">
          <Link className="link" href="/calendar">Calendar</Link>
          <Link className="link" href="/ladder">Ladder</Link>
          <Link className="link" href="/videos">Videos</Link>
          {user ? (
            <>
              <Link className="link" href="/dashboard">My Club</Link>
              {user.profile?.is_admin && <Link className="link" href="/admin">Admin</Link>}
              <form action="/auth/signout" method="post" className="inline-form">
                <button className="btn btn-ghost btn-sm" type="submit">Sign out</button>
              </form>
            </>
          ) : (
            <>
              <Link className="link" href="/signin">Sign in</Link>
              <Link className="btn btn-primary btn-sm" href="/join">{free ? "Join free" : "Become a member"}</Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
