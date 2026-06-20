const BILLING_TIMEZONE = "America/Sao_Paulo";

export const getBillingPeriod = (date = new Date()) => {
  // en-CA formata como YYYY-MM-DD, que é o formato que precisamos pra fatiar YYYY-MM.
  // pt-BR formataria como 06/2026 — incompatível com a comparação de período no banco.
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: BILLING_TIMEZONE,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(date);
  const year = parts.find(part => part.type === "year")?.value;
  const month = parts.find(part => part.type === "month")?.value;
  if (!year || !month) return date.toISOString().slice(0, 7);
  return `${year}-${month}`;
};

export const BILLING_PERIOD_TIMEZONE = BILLING_TIMEZONE;
