import { notFound } from "next/navigation";
import DesktopRecovery from "../../components/auth/DesktopRecovery";

export const dynamic = "force-dynamic";
export const metadata = { title: "Recover local Averidi account", robots: { index: false, follow: false } };

export default function DesktopRecoveryPage() {
  if (process.env.DASHBOARD_DESKTOP_MODE !== "true") notFound();
  return <DesktopRecovery />;
}
