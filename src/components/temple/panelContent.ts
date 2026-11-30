import type { ReactNode } from "react";

/**
 * What a view can put in the shared side panel instead of the panel for the engine's focus (project, part, plan, annex).
 * A view that shows things the engine has no focus level for (the Living Map view: an agent, a repo without an
 * agent.yaml) hands the panel its own content through `setPanelContent` (see VisualProps in views.ts). The panel draws
 * the header (with the Hide button) itself, so it looks like every other panel.
 */
export interface PanelOverride {
  /** Changes when another item is shown, so the panel starts at the top again. */
  key: string;
  /** What kind of thing this is, above the title. */
  kicker: ReactNode;
  title: string;
  sub?: ReactNode;
  body: ReactNode;
  /** Esc closes this first, before the engine zooms out. The view clears its selection and passes null. */
  onClose: () => void;
}
