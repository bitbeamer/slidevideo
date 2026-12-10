export class ProductionError extends Error {
  constructor(public code: string, message: string, public exitCode = 2, public context: Record<string, unknown> = {}) { super(message); }
}
export function requireCondition(condition: unknown, code: string, message: string, exitCode = 2, context: Record<string, unknown> = {}): asserts condition {
  if (!condition) throw new ProductionError(code, message, exitCode, context);
}
