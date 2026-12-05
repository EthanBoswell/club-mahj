import { beforeEach, describe, expect, it, vi } from "vitest";
import { WEBHOOK_SECRET, fakeStore, sign } from "./helpers";

const store = fakeStore();
const seatPaid = vi.fn(async () => "seated" as const);
vi.mock("@/lib/payments/orders", () => ({ getOrderStore: () => store }));
vi.mock("@/lib/payments/memberships", () => ({ getMembershipStore: () => null }));
vi.mock("@/lib/table-requests-store", () => ({ getTableRequestStore: () => ({ seatPaid }) }));

import { POST } from "@/app/api/clover/webhook/route";

const send = () => {
  const body = JSON.stringify({ type: "PAYMENT", status: "APPROVED", id: "pay-1", data: "sess-1" });
  return POST(new Request("https://club.example/api/clover/webhook", { method: "POST", body, headers: { "clover-signature": sign(body) } }));
};

beforeEach(() => {
  store.orders.length = 0;
  store.orders.push({
    id: "o1", productId: "open-play-drop-in", quantity: 1, amountCents: 1000, status: "pending",
    cloverSessionId: "sess-1", cloverPaymentId: null, email: null, userId: "u1", fulfilledAt: null, tableRequestId: "req-1",
  });
  seatPaid.mockReset().mockResolvedValue("seated");
  vi.stubEnv("CLOVER_WEBHOOK_SECRET", WEBHOOK_SECRET);
});

describe("drop-in fee payments", () => {
  it("seats the player once Clover confirms", async () => {
    const res = await send();
    expect(res.status).toBe(200);
    expect(store.orders[0].status).toBe("paid");
    expect(seatPaid).toHaveBeenCalledWith("req-1");
  });

  it("seats them only once when Clover repeats the event", async () => {
    await send();
    await send();
    expect(seatPaid).toHaveBeenCalledTimes(1);
  });

  it("asks Clover to retry when seating fails, and retries cleanly", async () => {
    seatPaid.mockRejectedValueOnce(new Error("db down"));
    expect((await send()).status).toBe(500);
    expect(store.orders[0].fulfilledAt).toBeNull();
    expect((await send()).status).toBe(200);
    expect(seatPaid).toHaveBeenCalledTimes(2);
  });
});
