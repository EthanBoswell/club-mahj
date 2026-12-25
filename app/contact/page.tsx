import ContactForm from "@/components/ContactForm";
import { getUser } from "@/lib/data";

export const dynamic = "force-dynamic";
export const metadata = { title: "Contact us | Club Mahj", description: "Questions about membership, lessons or private events? Send Club Mahj a message." };

export default async function Contact({ searchParams }: { searchParams: Promise<{ lesson?: string }> }) {
  const { lesson } = await searchParams;
  const message = typeof lesson === "string" ? lesson.slice(0, 500) : undefined;
  const user = await getUser();
  return (
    <section className="section">
      <div className="narrow">
        <span className="eyebrow">Contact us</span>
        <h1><span className="gold-text">Get in touch</span></h1>
        <p className="lede">Questions about membership, lessons, private events or anything else? Send us a message and we'll reply by email.</p>
        <div className="card"><ContactForm name={user?.profile?.display_name} email={user?.email} message={message} /></div>
      </div>
    </section>
  );
}
