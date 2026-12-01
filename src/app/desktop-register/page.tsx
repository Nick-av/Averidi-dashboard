import { notFound } from "next/navigation";
import DesktopRegister from "../../components/auth/DesktopRegister";

export const dynamic = "force-dynamic";
export const metadata = { title: "Join an Averidi workspace", robots: { index: false, follow: false } };

export default function DesktopRegisterPage() {
  if (process.env.DASHBOARD_DESKTOP_MODE !== "true") notFound();
  return <DesktopRegister />;
}
