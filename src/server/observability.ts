import { NextFunction, Request, Response } from "express";

interface HttpMetric {
  method: string;
  route: string;
  status: number;
  count: number;
  totalDurationMs: number;
}

export class ObservabilityRegistry {
  private readonly startedAt = new Date();
  private readonly httpMetrics = new Map<string, HttpMetric>();
  private requestSequence = 0;

  nextRequestId() {
    this.requestSequence += 1;
    return `req-${Date.now().toString(36)}-${this.requestSequence.toString(36)}`;
  }

  recordHttp(method: string, route: string, status: number, durationMs: number) {
    const key = `${method}:${route}:${status}`;
    const current = this.httpMetrics.get(key) ?? {
      method,
      route,
      status,
      count: 0,
      totalDurationMs: 0,
    };
    current.count += 1;
    current.totalDurationMs += durationMs;
    this.httpMetrics.set(key, current);
  }

  uptimeSeconds() {
    return Math.floor((Date.now() - this.startedAt.getTime()) / 1000);
  }

  toPrometheus() {
    const lines = [
      "# HELP bcb_process_uptime_seconds Process uptime in seconds.",
      "# TYPE bcb_process_uptime_seconds gauge",
      `bcb_process_uptime_seconds ${this.uptimeSeconds()}`,
      "# HELP bcb_http_requests_total Total HTTP requests by method, route and status.",
      "# TYPE bcb_http_requests_total counter",
    ];

    for (const metric of this.httpMetrics.values()) {
      const labels = `method="${metric.method}",route="${metric.route}",status="${metric.status}"`;
      lines.push(`bcb_http_requests_total{${labels}} ${metric.count}`);
    }

    lines.push("# HELP bcb_http_request_duration_ms_sum Total HTTP request duration in milliseconds.");
    lines.push("# TYPE bcb_http_request_duration_ms_sum counter");
    for (const metric of this.httpMetrics.values()) {
      const labels = `method="${metric.method}",route="${metric.route}",status="${metric.status}"`;
      lines.push(`bcb_http_request_duration_ms_sum{${labels}} ${metric.totalDurationMs.toFixed(3)}`);
    }

    return `${lines.join("\n")}\n`;
  }
}

export const createRequestLogger = (observability: ObservabilityRegistry) => {
  return (req: Request, res: Response, next: NextFunction) => {
    const startedAt = process.hrtime.bigint();
    const requestId = req.headers["x-request-id"]?.toString() || observability.nextRequestId();
    res.setHeader("x-request-id", requestId);

    res.on("finish", () => {
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
      const route = req.route?.path?.toString() || req.path;
      observability.recordHttp(req.method, route, res.statusCode, durationMs);
      console.log(JSON.stringify({
        level: res.statusCode >= 500 ? "error" : "info",
        event: "http_request",
        requestId,
        method: req.method,
        path: req.originalUrl,
        status: res.statusCode,
        durationMs: Number(durationMs.toFixed(2)),
      }));
    });

    next();
  };
};
