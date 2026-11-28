export type ContactMessage = { name: string; email: string; message: string };

/** How many messages one email address can send in an hour. */
export const CONTACT_LIMIT_PER_HOUR = 3;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Checks the contact form. `website` is a hidden field people never see; bots fill it in, so a
 * filled one is quietly treated as spam. Returns the message, "spam", or an error for the person.
 */
export function parseContact(f: { name: string; email: string; message: string; website?: string }): ContactMessage | "spam" | { error: string } {
  if (f.website?.trim()) return "spam";
  const name = f.name.trim();
  const email = f.email.trim();
  const message = f.message.trim();
  if (!name) return { error: "Please tell us your name." };
  if (name.length > 100) return { error: "Please keep your name under 100 characters." };
  if (!EMAIL.test(email) || email.length > 200) return { error: "Please enter an email address we can reply to." };
  if (message.length < 2) return { error: "Please write a message." };
  if (message.length > 5000) return { error: "Please keep your message under 5,000 characters." };
  return { name, email, message };
}

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** The email the club gets for each message. Reply-to is the sender, so replying just works. */
export function contactEmail(m: ContactMessage, adminUrl: string) {
  const text = `New message from the Club Mahj contact page.\n\nFrom: ${m.name} <${m.email}>\n\n${m.message}\n\nAll messages: ${adminUrl}`;
  const html =
    `<p>New message from the Club Mahj contact page.</p><p><strong>From:</strong> ${escape(m.name)} &lt;${escape(m.email)}&gt;</p>` +
    `<p style="white-space:pre-wrap">${escape(m.message)}</p><p><a href="${escape(adminUrl)}">All messages</a></p>`;
  return { subject: `Club Mahj contact: ${m.name.slice(0, 60)}`, text, html, replyTo: m.email };
}
