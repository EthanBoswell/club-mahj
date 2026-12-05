import { NextResponse } from "next/server";
import { MEMBERSHIP_PRODUCT } from "@/lib/payments/catalog";
import { getMembershipStore } from "@/lib/payments/memberships";
import { applyMembershipPayment } from "@/lib/payments/membership-service";
import { getOrderStore } from "@/lib/payments/orders";
import { parsePaymentEvent, verifyCloverSignature } from "@/lib/payments/webhook";
import { DROP_IN_PRODUCT_ID } from "@/lib/table-requests";
import { getTableRequestStore } from "@/lib/table-requests-store";

// Clover calls this after a Hosted Checkout payment. This is the only place an order is
// marked paid: the browser returning to the success page proves nothing.
export async function POST(request: Request) {
  const rawBody = await request.text();
  if (!verifyCloverSignature(rawBody, request.headers.get("clover-signature"), process.env.CLOVER_WEBHOOK_SECRET)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  let json: unknown;
  try {
    json = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const event = parsePaymentEvent(json);
  // Anything that is not an approved payment is acknowledged and ignored, so Clover does not keep retrying.
  if (!event || event.type !== "PAYMENT" || event.status !== "APPROVED") return NextResponse.json({ ok: true });

  const orders = getOrderStore();
  if (!orders) return NextResponse.json({ error: "Orders are not configured" }, { status: 503 });

  const found = await orders.findBySessionId(event.sessionId);
  if (!found) return NextResponse.json({ ok: true, ignored: "unknown session" });

  const order = (await orders.markPaid(event.sessionId, event.paymentId)) ?? found;

  // A drop-in fee seats the player at the table they were accepted to. If that fails we answer with
  // an error so Clover retries; the claim keeps a repeat delivery from doing it twice.
  if (order.productId === DROP_IN_PRODUCT_ID && order.tableRequestId) {
    const requests = getTableRequestStore();
    if (!requests) return NextResponse.json({ error: "Table requests are not configured" }, { status: 503 });
    if (!(await orders.claimFulfillment(order.id))) return NextResponse.json({ ok: true });
    try {
      await requests.seatPaid(order.tableRequestId);
    } catch {
      await orders.releaseFulfillment(order.id);
      return NextResponse.json({ error: "Could not seat the player" }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  }

  // Only a membership payment has anything more to do: it adds a month. If that fails we answer
  // with an error so Clover retries.
  if (order.productId !== MEMBERSHIP_PRODUCT.id) return NextResponse.json({ ok: true });
  const members = getMembershipStore();
  if (!members) return NextResponse.json({ error: "Memberships are not configured" }, { status: 503 });
  try {
    await applyMembershipPayment({ store: members, orders }, order);
  } catch {
    return NextResponse.json({ error: "Could not apply the payment" }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
