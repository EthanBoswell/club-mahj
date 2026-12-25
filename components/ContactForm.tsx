"use client";
import { useActionState } from "react";
import { sendContactMessage } from "@/app/actions";

export default function ContactForm({ name, email, message }: { name?: string; email?: string; message?: string }) {
  const [state, action, pending] = useActionState(sendContactMessage, null);
  if (state?.ok) return <p className="notice notice-info" role="status">{state.message}</p>;
  return (
    <form className="stack" action={action}>
      <div className="row-2">
        <label>Your name<input name="name" required maxLength={100} defaultValue={name} autoComplete="name" /></label>
        <label>Email<input name="email" type="email" required maxLength={200} defaultValue={email} autoComplete="email" /></label>
      </div>
      <label>Message<textarea name="message" defaultValue={message} required maxLength={5000} rows={6} placeholder="Questions about membership, lessons, private events…" /></label>
      {/* Hidden from people; bots fill it in. */}
      <label aria-hidden="true" style={{ position: "absolute", left: "-10000px", width: 1, height: 1, overflow: "hidden" }}>
        Website<input name="website" tabIndex={-1} autoComplete="off" />
      </label>
      {state && !state.ok && <p className="notice notice-error" role="alert">{state.message}</p>}
      <button className="btn btn-primary" type="submit" disabled={pending}>{pending ? "Sending…" : "Send message"}</button>
    </form>
  );
}
