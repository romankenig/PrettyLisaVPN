export function displayVersion(value?: string | null): string | undefined {
  return value?.match(/^(\d+\.\d+\.\d+)(?:[-+].*)?$/)?.[1];
}
