"use client";
import Link from "next/link";

// Shown instead of a blank crash page if something on the server fails.
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <section className="section">
      <div className="narrow">
        <h1><span className="gold-text">Something went wrong</span></h1>
        <p className="lede">This page couldn't load just now. Please try again in a moment.</p>
        <div className="actions">
          <button className="btn btn-primary" onClick={reset}>Try again</button>
          <Link className="btn btn-ghost" href="/">Home</Link>
        </div>
      </div>
    </section>
  );
}
