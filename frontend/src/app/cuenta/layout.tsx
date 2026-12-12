import type { ReactNode } from "react";
import { Barlow } from "next/font/google";

const barlow = Barlow({ subsets: ["latin"], weight: ["400", "500", "600", "700"] });

/** La pantalla de IOL usa Barlow; el resto de la app sigue con DM Sans. */
export default function CuentaLayout({ children }: Readonly<{ children: ReactNode }>) {
  return <div className={`${barlow.className} flex min-h-full flex-1 flex-col bg-white text-[#06083f]`}>{children}</div>;
}
