import { isClerkMode } from "@/lib/auth-mode";
import SettingsContent from "./SettingsContent";

export const dynamic = "force-dynamic";

export default function SettingsPage() {
  return <SettingsContent managedIdentity={isClerkMode()} />;
}
