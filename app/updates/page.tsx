import Link from "next/link";
export const metadata = { title: "Text Me About Upcoming Events | Club Mahj", description: "Get updates about Club Mahj lessons and gatherings." };
export default function Updates() {
  const signup = process.env.CLUB_MAHJ_SMS_SIGNUP_URL?.trim();
  return <section className="section"><div className="narrow">
    <span className="eyebrow">Stay in the loop</span>
    <h1 className="gold-text">Text Me About Upcoming Events</h1>
    <p className="lede">Can't make it today? We'd love to have you at the next lesson, open play, or special event.</p>
    <div className="card">
      <h2>Get Club Mahj updates</h2>
      <p>Choose to receive text updates about upcoming Club Mahj events.</p>
      {signup && /^https:\/\//i.test(signup) ? <a className="btn btn-primary" href={signup}>Sign up for text updates</a> : <><p className="muted">Our new signup form is coming soon. Visit our existing Club Mahj links in the meantime.</p><a className="btn btn-primary" href="https://linktr.ee/clubmahjclt">Visit Club Mahj signup links</a></>}
      <p><Link href="/">Back to Club Mahj</Link></p>
    </div>
  </div></section>;
}
