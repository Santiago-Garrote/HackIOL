import { randomUUID } from "node:crypto";

export const now = () => new Date().toISOString();
export const newId = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}`;
