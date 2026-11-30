import "./dashboard-ui.css";
import type { ReactNode } from "react";
import DashboardSessionRenewal from "../components/auth/DashboardSessionRenewal";
import PwaServiceWorkerRegistration from "../components/pwa/PwaServiceWorkerRegistration";
import PwaInstallationExperience from "../components/pwa/PwaInstallationExperience";
import PwaConnectivityStatus from "../components/pwa/PwaConnectivityStatus";

export const metadata = { title: "Averidi Dashboard", robots: { index: false, follow: false } };

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body style={{fontFamily:"system-ui, sans-serif", margin:0}}><DashboardSessionRenewal /><PwaServiceWorkerRegistration /><PwaInstallationExperience /><PwaConnectivityStatus />{children}</body></html>;
}
