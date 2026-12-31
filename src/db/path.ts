export function databasePath(): string {
  return process.env.DATABASE_PATH ?? "./finance.db";
}
