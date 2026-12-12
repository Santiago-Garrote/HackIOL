import type { Metadata } from "next";
import { AccountStatement } from "@/components/cuenta/AccountStatement";

export const metadata: Metadata = {
  title: "Estado de cuenta (concepto) · Blindame",
};

export default function CuentaPage() {
  return <AccountStatement />;
}
