import { notFound } from "next/navigation";
import DesktopLocalSetup from "../../components/auth/DesktopLocalSetup";

export const dynamic = "force-dynamic";
export const metadata = { title: "Set up Averidi Dashboard", robots: { index: false, follow: false } };

export default function DesktopSetupPage() {
  if (process.env.DASHBOARD_DESKTOP_MODE !== "true") notFound();
  return <DesktopLocalSetup />;
}
