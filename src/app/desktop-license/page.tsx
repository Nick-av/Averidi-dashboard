import { notFound } from "next/navigation";
import DesktopLicense from "../../components/auth/DesktopLicense";

export const dynamic = "force-dynamic";
export const metadata = { title: "Averidi Desktop licence", robots: { index: false, follow: false } };

export default function DesktopLicensePage() {
  if (process.env.DASHBOARD_DESKTOP_MODE !== "true") notFound();
  return <DesktopLicense />;
}
