import Link from "next/link";

export default function Footer() {
  return (
    <footer className="site-footer">
      <div className="wrap">
        <div>
          <strong>Club Mahj</strong> · Bringing us together, one tile at a time
        </div>
        <div className="actions">
          <Link href="/academy">Academy</Link>
          <Link href="/calendar">Calendar</Link>
          <Link href="/ladder">Ladder</Link>
          <Link href="/join">Join</Link>
          <Link href="/contact">Contact us</Link>
        </div>
        <div className="actions">
          <Link href="/terms">Terms</Link>
          <Link href="/privacy">Privacy</Link>
          <Link href="/cancellation">Cancellation</Link>
        </div>
      </div>
    </footer>
  );
}
