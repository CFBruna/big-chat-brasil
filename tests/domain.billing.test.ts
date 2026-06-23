import { describe, expect, it } from "vitest";
import { applyMessageCharge } from "../src/domain/billing";
import { Client } from "../src/types";

const makeClient = (overrides: Partial<Client>): Client => ({
  id: "client-test",
  name: "Cliente Teste",
  documentId: "12345678901",
  documentType: "CPF",
  planType: "prepaid",
  active: true,
  ...overrides,
});

describe("applyMessageCharge", () => {
  it("rejects prepaid charge when balance is zero", () => {
    const client = makeClient({ balance: 0 });

    const result = applyMessageCharge(client, "normal", "tx-zero", "2026-06-24T12:00:00.000Z");

    expect(result).toMatchObject({
      status: 402,
      error: "Saldo insuficiente",
    });
    expect(client.balance).toBe(0);
  });

  it("allows prepaid charge when balance is exactly equal to the cost", () => {
    const client = makeClient({ balance: 0.5 });

    const result = applyMessageCharge(client, "urgent", "tx-exact", "2026-06-24T12:00:00.000Z");

    expect("status" in result).toBe(false);
    if ("status" in result) return;
    expect(result.cost).toBe(0.5);
    expect(result.currentBalance).toBe(0);
    expect(result.transaction).toMatchObject({
      id: "tx-exact",
      clientId: "client-test",
      type: "debit",
      amount: 0.5,
      newBalanceOrUsage: 0,
    });
    expect(client.balance).toBe(0);
  });

  it("allows postpaid charge that reaches the exact monthly limit", () => {
    const client = makeClient({
      planType: "postpaid",
      balance: undefined,
      limit: 50,
      consumed: 49.5,
      billingPeriod: "2026-06",
    });

    const result = applyMessageCharge(client, "urgent", "tx-limit", "2026-06-24T12:00:00.000Z");

    expect("status" in result).toBe(false);
    if ("status" in result) return;
    expect(result.cost).toBe(0.5);
    expect(result.currentBalance).toBe(50);
    expect(result.transaction.newBalanceOrUsage).toBe(50);
    expect(client.consumed).toBe(50);
  });

  it("rejects postpaid charge when client is already at the monthly limit", () => {
    const client = makeClient({
      planType: "postpaid",
      balance: undefined,
      limit: 50,
      consumed: 50,
      billingPeriod: "2026-06",
    });

    const result = applyMessageCharge(client, "normal", "tx-over", "2026-06-24T12:00:00.000Z");

    expect(result).toMatchObject({
      status: 402,
      error: "Limite de consumo excedido",
    });
    expect(client.consumed).toBe(50);
  });
});
