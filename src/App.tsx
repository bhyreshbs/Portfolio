import "@/fonts";
import "@/styles/globals.css";
import SmoothScrollProvider from "@/components/providers/SmoothScrollProvider";
import Workbench from "@/components/workbench/Workbench";
import LiquidNav from "@/components/ui/LiquidNav";
import CinematicHero from "@/components/hero/CinematicHero";
import Preloader from "@/components/ui/preloader/Preloader";
import Notices from "@/components/ui/Notices";
import { SceneNetworkError, SmallScreenGate } from "@/components/ui/StatusPages";
import SceneStop from "@/components/workbench/SceneStop";
import { AboutPanel, ContactPanel, FeedbackPanel, FlipHint, SkillsHint, SkillsPanel, WorkPanel } from "@/components/workbench/panels";
import { ABOUT, PROJECTS } from "@/lib/content";

/** The whole site: one page of camera stops over the 3D desk (was app/layout.tsx + app/page.tsx). */
export default function App() {
  return (
    <SmoothScrollProvider>
      {/* overflow-x-clip (not hidden): hidden would make <main> a scroll container and break the hero's position: sticky */}
      <main className="relative overflow-x-clip bg-canvas text-ink">
        <Preloader />
        <Workbench />
        <LiquidNav />
        <Notices />
        <SceneNetworkError />
        <SmallScreenGate />

        {/* The camera path: one stop per section, each framing its object on the desk */}
        <CinematicHero />
        <SceneStop
          stop="about"
          id="about"
          label="The polaroid"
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
          label="The laptop"
          title="Skills"
          lede="Python and C++ for the models, React for the interfaces, Postgres and Supabase underneath."
          aside={<SkillsHint />}
          wide
          hold
          stackHold={false}
        >
          <SkillsPanel />
        </SceneStop>
        <SceneStop
          stop="work"
          id="projects"
          label="The monitor"
          title="Work"
          lede="Five projects, from low-light image restoration to a plain-English cloud console. Each one takes the monitor in turn."
          stackLede={false}
          wide
          hold
          holdScreens={3}
          steps={PROJECTS.length}
        >
          <WorkPanel />
        </SceneStop>
        <SceneStop
          stop="feedback"
          id="feedback"
          label="The tablet"
          title="Feedback"
          lede="Tell me what you think of the site, or anything else. The pen on the tablet writes it out as you type."
          stackHold
        >
          <FeedbackPanel />
        </SceneStop>
        <SceneStop
          stop="contact"
          tuck
          id="contact"
          label="The desk"
          title="Contact"
          lede="Email is quickest. LinkedIn, GitHub and X work too, and the resume is one click away."
        >
          <ContactPanel />
        </SceneStop>
      </main>
    </SmoothScrollProvider>
  );
}
