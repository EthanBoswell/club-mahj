import Link from "next/link";
import { getAnyProduct } from "@/lib/payments/catalog";
import { getOrderStore } from "@/lib/payments/orders";
import { DROP_IN_PRODUCT_ID } from "@/lib/table-requests";

export const dynamic = "force-dynamic";
export const metadata = { title: "Thank you | Club Mahj" };

export default async function CheckoutSuccess({ searchParams }: { searchParams: Promise<{ session_id?: string }> }) {
  const { session_id } = await searchParams;
  const store = getOrderStore();
  const order = session_id && store ? await store.findBySessionId(session_id) : null;
  const product = order ? getAnyProduct(order.productId) : undefined;
  const confirmed = order?.status === "paid";
  const dropIn = order?.productId === DROP_IN_PRODUCT_ID;

  return (
    <section className="page-head">
      <div className="narrow">
        <span className="eyebrow">{confirmed ? "Payment confirmed" : "Payment received"}</span>
        <h1><span className="gold-text">Thank you</span></h1>
        <p className="lede">
          {dropIn ? "Open play drop-in. " : product ? `${product.name}${order && order.quantity > 1 ? ` x ${order.quantity}` : ""}. ` : ""}
          {confirmed
            ? dropIn ? "Your payment is confirmed and your seat is yours. See you at the table!" : "Your payment is confirmed. We will be in touch with the details."
            : "We are waiting for Clover to confirm your payment. This usually takes a few seconds; refresh this page to check."}
        </p>
        <div className="cta-row">
          <Link className="btn btn-primary" href="/calendar">Back to the calendar</Link>
        </div>
      </div>
    </section>
  );
}
