import { Message } from "../types";

// Quantidade máxima de mensagens urgentes processadas consecutivamente antes de
// forçar uma normal, evitando que mensagens normais fiquem esperando indefinidamente.
export const MAX_URGENT_BURST = 3;

// Tempo máximo que uma mensagem normal pode esperar na fila antes de ser promovida,
// independentemente de quantas urgentes ainda existam.
export const NORMAL_STARVATION_MS = 5000;

export interface QueueSelection {
  message?: Message;
  consecutiveUrgent: number;
}

/**
 * Escolhe a próxima mensagem para processar sem deixar as normais morrerem na fila.
 *
 * Urgentes continuam tendo prioridade, mas depois de MAX_URGENT_BURST seguidas
 * ou quando a normal mais antiga esperar demais, a próxima obrigatoriamente
 * vira uma normal.
 */
export const selectNextQueuedMessage = (
  queuedMessages: Message[],
  consecutiveUrgent: number,
  now = Date.now(),
): QueueSelection => {
  const byArrival = (a: Message, b: Message) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime();
  const urgent = queuedMessages.filter(m => m.priority === "urgent").sort(byArrival);
  const normal = queuedMessages.filter(m => m.priority === "normal").sort(byArrival);
  const oldestNormal = normal[0];
  const normalWaitMs = oldestNormal ? now - new Date(oldestNormal.timestamp).getTime() : 0;

  // Se o burst de urgentes foi atingido ou a normal mais antiga está esperando demais, ela passa na frente.
  if (oldestNormal && (consecutiveUrgent >= MAX_URGENT_BURST || normalWaitMs >= NORMAL_STARVATION_MS)) {
    return { message: oldestNormal, consecutiveUrgent: 0 };
  }

  if (urgent[0]) {
    return { message: urgent[0], consecutiveUrgent: consecutiveUrgent + 1 };
  }

  return { message: normal[0], consecutiveUrgent: 0 };
};
