export class AppError extends Error {
  public readonly status: number;
  public readonly details?: string;

  constructor(status: number, message: string, details?: string) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.details = details;
  }
}

export const toErrorResponse = (error: unknown) => {
  if (error instanceof AppError) {
    return {
      status: error.status,
      body: {
        error: error.message,
        ...(error.details ? { details: error.details } : {}),
      },
    };
  }

  return {
    status: 500,
    body: { error: "Erro interno do servidor" },
  };
};
