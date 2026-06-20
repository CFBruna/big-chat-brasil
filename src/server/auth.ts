import { NextFunction, Request, Response } from "express";
import jwt, { JwtPayload } from "jsonwebtoken";
import { Client } from "../types";
import { ServerConfig } from "./config";
import { AppError } from "./errors";
import { AppRepository } from "./repositories/types";

export type AuthenticatedRequest = Request & { client?: Client; tokenPayload?: JwtPayload };

const getTokenFromRequest = (req: Request) => {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith("Bearer ")) return authHeader.replace("Bearer ", "");
  // EventSource do browser não suporta headers customizados, então o token
  // precisa ir na query string pra o endpoint SSE /api/events funcionar.
  const queryToken = req.query.token;
  return typeof queryToken === "string" ? queryToken : null;
};

export const signClientToken = (client: Client, config: ServerConfig) => jwt.sign(
  {
    role: "client",
    documentType: client.documentType,
    // Não colocamos dados sensíveis no payload, o ID do cliente vai como `sub`.
    // Ownership é validado buscando o cliente no banco a cada request (linha 40),
    // não confiando só no que está dentro do token.
  },
  config.jwtSecret,
  {
    subject: client.id,
    expiresIn: config.jwtExpiresIn as jwt.SignOptions["expiresIn"],
  },
);

export const createAuthMiddleware = (repo: AppRepository, config: ServerConfig) => {
  const authenticateClient = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const token = getTokenFromRequest(req);
      if (!token) throw new AppError(401, "Nenhum token fornecido");

      const decoded = jwt.verify(token, config.jwtSecret);
      if (typeof decoded === "string" || decoded.role !== "client" || typeof decoded.sub !== "string") {
        throw new AppError(401, "Token inválido ou expirado");
      }

      const client = await repo.getClientById(decoded.sub);
      if (!client) throw new AppError(401, "Token inválido ou expirado");
      if (!client.active) throw new AppError(403, "Conta de empresa inativa ou bloqueada");

      req.client = client;
      req.tokenPayload = decoded;
      next();
    } catch (error) {
      if (error instanceof AppError) return res.status(error.status).json({ error: error.message, details: error.details });
      return res.status(401).json({ error: "Token inválido ou expirado" });
    }
  };

  const requireAdmin = (req: Request, res: Response, next: NextFunction) => {
    const headerToken = req.headers["x-admin-token"];
    const bearerToken = getTokenFromRequest(req);

    if (headerToken === config.adminToken || bearerToken === config.adminToken) return next();

    if (bearerToken) {
      try {
        const decoded = jwt.verify(bearerToken, config.jwtSecret);
        if (typeof decoded !== "string" && decoded.role === "admin") return next();
      } catch {
        // fall through to forbidden
      }
    }

    return res.status(403).json({ error: "Acesso administrativo requerido" });
  };

  return { authenticateClient, requireAdmin };
};

export const canAccessClient = (req: AuthenticatedRequest, clientId: string) => req.client?.id === clientId;
