import { Response } from "express";

export class EventHub {
  // Set de objetos em vez de Map<clientId, res> pra suportar múltiplas abas abertas
  // pelo mesmo cliente ao mesmo tempo. Com Map, a segunda aba sobrescreveria a primeira.
  private readonly subscribers = new Set<{ clientId: string; res: Response }>();

  subscribe(clientId: string, res: Response) {
    const subscriber = { clientId, res };
    this.subscribers.add(subscriber);
    return () => this.subscribers.delete(subscriber);
  }

  emit(clientId: string, event: string, payload: unknown) {
    for (const subscriber of this.subscribers) {
      if (subscriber.clientId === clientId) {
        subscriber.res.write(`event: ${event}\n`);
        subscriber.res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    }
  }
}
