import { NextResponse } from "next/server";
import { getUser } from "@/lib/data";
import { getClubSettings } from "@/lib/admin/store";
import { memberStanding, membershipProductAt } from "@/lib/members";
import { startCheckout } from "@/lib/payments/checkout";
import { siteOrigin } from "@/lib/site";

// Starts the checkout for one month of membership. Only people an admin has approved can pay.
// The price is today's: the sale price while a sale runs. The order is tied to the signed-in
// member, and the webhook adds the month once Clover confirms the payment.
export async function POST(request: Request) {
  const origin = siteOrigin(request);
  const user = await getUser();
  if (!user) return NextResponse.redirect(`${origin}/signin?returnTo=%2Fmembership`, 303);

  const now = new Date();
  const standing = memberStanding(user.profile?.member_status, null, now);
  if (standing.kind === "pending" || standing.kind === "rejected") {
    return NextResponse.redirect(`${origin}/membership?checkout=not_approved`, 303);
  }

  const product = membershipProductAt(await getClubSettings(), now);
  const next = await startCheckout({
    product, quantity: 1, user: { id: user.id, email: user.email }, origin, backTo: "/membership",
  });
  return NextResponse.redirect(next, 303);
}
