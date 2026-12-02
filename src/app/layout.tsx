import "./dashboard-ui.css";
import type { ReactNode } from "react";
import DashboardSessionRenewal from "../components/auth/DashboardSessionRenewal";
import PwaServiceWorkerRegistration from "../components/pwa/PwaServiceWorkerRegistration";
import PwaInstallationExperience from "../components/pwa/PwaInstallationExperience";
import PwaConnectivityStatus from "../components/pwa/PwaConnectivityStatus";

export const metadata = {
  title: "Averidi Dashboard",
  robots: { index: false, follow: false },
  icons: {
    icon: [
      { url: "/dashboard/app/brand/favicon.ico", sizes: "any" },
      { url: "/dashboard/app/brand/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/dashboard/app/brand/favicon-16x16.png", sizes: "16x16", type: "image/png" },
    ],
    apple: [
      { url: "/dashboard/app/brand/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body style={{fontFamily:"system-ui, sans-serif", margin:0}}><DashboardSessionRenewal /><PwaServiceWorkerRegistration /><PwaInstallationExperience /><PwaConnectivityStatus />{children}</body></html>;
}
