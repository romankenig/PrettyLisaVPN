export interface ConnectionAttempt {
  readonly method: string;
  readonly previousMethod: string | null;
  readonly retry: boolean;
  readonly index?: number;
  readonly total?: number;
  readonly cleaning?: boolean;
}
export function attemptMessage(attempt: ConnectionAttempt): string {
  if (attempt.cleaning) return "Завершаем предыдущую попытку…";
  if (attempt.index && attempt.total)
    return `Пробуем способ ${attempt.index} из ${attempt.total}: ${attempt.method}…`;
  return attempt.previousMethod
    ? `${attempt.previousMethod} не подключился, пробую ${attempt.method}…`
    : `Пробую ${attempt.method}…`;
}
