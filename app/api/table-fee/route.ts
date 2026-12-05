import { NextResponse } from "next/server";
import { getGame, getUser } from "@/lib/data";
import { startCheckout } from "@/lib/payments/checkout";
import { siteOrigin } from "@/lib/site";
import { dropInProduct } from "@/lib/table-requests";
import { getTableRequestStore } from "@/lib/table-requests-store";

// Starts the Clover checkout for an open-play drop-in fee. Only the person the host accepted can pay,
// only while their seat is held, and the price is the one stored on the request when the host
// accepted (never taken from the browser). The webhook seats them once Clover confirms the payment.
export async function POST(request: Request) {
  const origin = siteOrigin(request);
  const form = await request.formData();
  const requestId = String(form.get("request_id") ?? "");
  const user = await getUser();
  if (!user) return NextResponse.redirect(`${origin}/signin?returnTo=%2Fcalendar`, 303);

  const store = getTableRequestStore();
  const req = store ? await store.getRequest(requestId) : null;
  if (!req || req.userId !== user.id) return NextResponse.redirect(`${origin}/calendar`, 303);
  const back = `/games/${req.gameId}`;
  const game = await getGame(req.gameId);
  if (!game || game.status !== "open" || new Date(game.starts_at) <= new Date() || req.status !== "accepted" || !req.feeCents) {
    return NextResponse.redirect(`${origin}${back}?error=${encodeURIComponent("This seat isn't waiting for a payment any more.")}`, 303);
  }

  const next = await startCheckout({
    product: dropInProduct(req.feeCents, game.title), quantity: 1, user: { id: user.id, email: user.email },
    origin, backTo: back, tableRequestId: req.id,
  });
  return NextResponse.redirect(next, 303);
}
