import Link from "next/link";
import { House, Settings2, CalendarDays, SquarePen, Inbox, MessageCircle, ChartNoAxesColumn, Zap, Megaphone, LogOut, Globe2 } from "lucide-react";
import { Brand } from "./brand";
import { logoutAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
const sections = [{ label: "Calendrier", href:"calendar", icon: CalendarDays }, { label: "Composer", href:"composer", icon: SquarePen }, { label: "Inbox", href:"inbox", icon: Inbox }, { label: "Commentaires", href:"comments", icon: MessageCircle }, { label: "Statistiques", href:"analytics", icon: ChartNoAxesColumn }, { label: "Automatisations", href:"automations", icon: Zap }, { label: "Pubs Meta", href:"ads", icon: Megaphone },{label:"Notifications",href:"notifications",icon:Inbox}];
export function AppShell({ children, active, name, timezone }: { children: React.ReactNode; active: string; name: string; timezone: string }) {
  return <div className="app-shell"><aside className="sidebar"><Link href="/" aria-label="SocialPlug, accueil"><Brand /></Link>
    <nav aria-label="Navigation principale" className="nav"><Link className={active === "home" ? "nav-link active" : "nav-link"} href="/" aria-current={active === "home" ? "page" : undefined}><House />Accueil</Link>
      <Link className={active === "settings" ? "nav-link active" : "nav-link"} href="/settings" aria-current={active === "settings" ? "page" : undefined}><Settings2 />Réglages</Link>
      <div className="nav-upcoming">{sections.map(({ label, href, icon: Icon }) => <Link href={`/${href}`} aria-current={active===href?"page":undefined} className={active===href?"nav-link active":"nav-link"} key={label}><Icon /><span>{label}</span></Link>)}</div>
    </nav><div className="sidebar-bottom"><span className="local-dot" />Application personnelle</div></aside>
    <div className="workspace"><header className="topbar"><div><strong>Bonjour,</strong><p>{name}</p></div><form action={logoutAction}><Button variant="ghost" size="sm"><LogOut data-icon="inline-start" />Se déconnecter</Button></form></header>
      <main id="main-content" className="main-content">{children}</main><footer className="workspace-footer"><span>SocialPlug · Espace personnel</span><span><Globe2 aria-hidden="true" />Local · {timezone}</span></footer>
    </div></div>;
}
