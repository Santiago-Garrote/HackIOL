import type { Metadata } from "next";
import { IolAccountStatement } from "@/components/cuenta/IolAccountStatement";

export const metadata: Metadata = {
  title: "Estado de Cuenta · Demo HackaIOL",
};

export default function CuentaPage() {
  return <IolAccountStatement />;
}
