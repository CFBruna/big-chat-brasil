import { GoogleGenAI } from "@google/genai";

export class AiSuggestionService {
  private client: GoogleGenAI | null = null;

  constructor(
    private readonly apiKey?: string,
    private readonly secondary?: {
      endpoint?: string;
      apiKey?: string;
      model?: string;
    },
  ) {}

  async suggest(chatContext: string) {
    try {
      const ai = this.getClient();
      if (ai) {
        const response = await ai.models.generateContent({
          model: "gemini-3.5-flash",
          contents: `Analise as mensagens trocadas abaixo no suporte de chat empresarial. Escreva uma sugestão de resposta curta, profissional e acolhedora em português brasileiro para a empresa responder ao cliente final. Retorne apenas o texto final.

Histórico do suporte:
${chatContext || "(Nenhuma mensagem registrada)"}

Resposta sugerida:`,
        });
        if (response.text) return response.text.trim();
      }
    } catch (error) {
      console.error("[AI] Gemini request failed, trying secondary model.", error);
    }

    const secondaryResponse = await this.trySecondary(chatContext);
    if (secondaryResponse) {
      return secondaryResponse;
    }

    const fallbackDrafts = [
      "Olá! Compreendo perfeitamente. Como posso ajudar você a resolver isso agora?",
      "Olá! Obrigado pelo contato. Nosso time já está avaliando essa questão para você.",
      "Perfeito! Vou consultar essas informações e retorno logo em seguida.",
      "Boa tarde! Confirmamos que recebemos seu contato e estamos dando prioridade ao seu caso.",
    ];
    return fallbackDrafts[Math.floor(Math.random() * fallbackDrafts.length)]!;
  }

  private getClient() {
    if (!this.apiKey || this.apiKey === "MY_GEMINI_API_KEY") return null;
    if (!this.client) this.client = new GoogleGenAI({ apiKey: this.apiKey });
    return this.client;
  }

  private async trySecondary(chatContext: string) {
    if (!this.secondary?.endpoint || !this.secondary.apiKey || !this.secondary.model) return null;

    try {
      const response = await fetch(this.secondary.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.secondary.apiKey}`,
        },
        body: JSON.stringify({
          model: this.secondary.model,
          messages: [
            {
              role: "system",
              content: "Escreva uma sugestão curta, profissional e acolhedora em português brasileiro. Retorne apenas o texto final.",
            },
            {
              role: "user",
              content: chatContext || "(Nenhuma mensagem registrada)",
            },
          ],
          temperature: 0.3,
        }),
      });

      if (!response.ok) return null;
      const data = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
      const text = data.choices?.[0]?.message?.content?.trim();
      return text || null;
    } catch (error) {
      console.error("[AI] Secondary model request failed, using local fallback.", error);
      return null;
    }
  }
}
