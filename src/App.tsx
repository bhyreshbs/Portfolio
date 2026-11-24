import "@/fonts";
import "@/styles/globals.css";
import SmoothScrollProvider from "@/components/providers/SmoothScrollProvider";
import Workbench from "@/components/workbench/Workbench";
import LiquidNav from "@/components/ui/LiquidNav";
import SceneRail from "@/components/ui/SceneRail";
import CinematicHero from "@/components/hero/CinematicHero";
import Preloader from "@/components/ui/preloader/Preloader";
import ChatWidget from "@/components/chat/ChatWidget";
import SceneStop from "@/components/workbench/SceneStop";
import { AboutPanel, ContactPanel, FlipHint, SkillsHint, SkillsPanel, WorkPanel } from "@/components/workbench/panels";
import { ABOUT } from "@/lib/content";

/** The whole site: one page of camera stops over the 3D desk (was app/layout.tsx + app/page.tsx). */
export default function App() {
  return (
    <SmoothScrollProvider>
      {/* overflow-x-clip (not hidden): hidden would make <main> a scroll container and break the hero's position: sticky */}
      <main className="relative overflow-x-clip bg-canvas text-ink">
        <Preloader />
        <Workbench />
        <LiquidNav />
        <SceneRail />

        {/* The camera path: one stop per section, each framing its object on the desk */}
        <CinematicHero />
        <SceneStop
          stop="about"
          id="about"
          label="Fig. 1 · The polaroid"
          title="About"
          lede={ABOUT.statement}
          aside={<FlipHint />}
          hold
        >
          <AboutPanel />
        </SceneStop>
        <SceneStop
          stop="skills"
          id="skills"
          label="Fig. 2 · The laptop"
          title="Skills"
          lede="Python and C++ for the models, React for the interfaces, Postgres and Supabase underneath."
          aside={<SkillsHint />}
          wide
          hold
        >
          <SkillsPanel />
        </SceneStop>
        <SceneStop
          stop="work"
          id="projects"
          label="Fig. 3 · The monitor"
          title="Work"
          lede="Fraud detection graphs, an offline assistant for health workers, plain-English cloud provisioning and more."
          wide
        >
          <WorkPanel />
        </SceneStop>
        <SceneStop
          stop="contact"
          id="contact"
          label="Fig. 4 · The desk at night"
          title="Contact"
          lede="Email is quickest. LinkedIn, GitHub and X work too, and the résumé is one click away."
        >
          <ContactPanel />
        </SceneStop>

        <ChatWidget />
      </main>
    </SmoothScrollProvider>
  );
}
