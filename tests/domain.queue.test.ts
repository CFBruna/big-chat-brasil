import { describe, expect, it } from "vitest";
import { MAX_URGENT_BURST, NORMAL_STARVATION_MS, selectNextQueuedMessage } from "../src/domain/queue";
import { Message } from "../src/types";

const baseTime = new Date("2026-06-24T12:00:00.000Z").getTime();
const at = (offsetMs: number) => new Date(baseTime + offsetMs).toISOString();

const makeMessage = (id: string, priority: Message["priority"], timestamp: string): Message => ({
  id,
  conversationId: "convo-test",
  content: id,
  sentBy: { id: "client-test", type: "client" },
  timestamp,
  priority,
  messageType: "whatsapp",
  status: "queued",
  cost: priority === "urgent" ? 0.5 : 0.25,
});

describe("selectNextQueuedMessage", () => {
  it("returns no message for an empty queue", () => {
    expect(selectNextQueuedMessage([], 0, baseTime)).toEqual({
      message: undefined,
      consecutiveUrgent: 0,
    });
  });

  it("selects the oldest normal message when only normal messages exist", () => {
    const selection = selectNextQueuedMessage([
      makeMessage("normal-new", "normal", at(-1000)),
      makeMessage("normal-old", "normal", at(-2000)),
    ], 2, baseTime);

    expect(selection.message?.id).toBe("normal-old");
    expect(selection.consecutiveUrgent).toBe(0);
  });

  it("selects the oldest urgent message when only urgent messages exist", () => {
    const selection = selectNextQueuedMessage([
      makeMessage("urgent-new", "urgent", at(-1000)),
      makeMessage("urgent-old", "urgent", at(-2000)),
    ], 1, baseTime);

    expect(selection.message?.id).toBe("urgent-old");
    expect(selection.consecutiveUrgent).toBe(2);
  });

  it("selects a normal message when the urgent burst reaches MAX_URGENT_BURST", () => {
    const selection = selectNextQueuedMessage([
      makeMessage("urgent", "urgent", at(-2000)),
      makeMessage("normal", "normal", at(-1000)),
    ], MAX_URGENT_BURST, baseTime);

    expect(selection.message?.id).toBe("normal");
    expect(selection.consecutiveUrgent).toBe(0);
  });

  it("selects a starved normal message after NORMAL_STARVATION_MS", () => {
    const selection = selectNextQueuedMessage([
      makeMessage("urgent", "urgent", at(-1000)),
      makeMessage("normal-starved", "normal", at(-NORMAL_STARVATION_MS)),
    ], 0, baseTime);

    expect(selection.message?.id).toBe("normal-starved");
    expect(selection.consecutiveUrgent).toBe(0);
  });
});
