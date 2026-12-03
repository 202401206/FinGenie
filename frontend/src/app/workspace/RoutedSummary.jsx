import AISummaryPage from "../../features/summary/AISummaryPage.jsx";
import SummaryV2Page from "../../features/summary/SummaryV2Page.jsx";
import { useWorkspaceExperience } from "../../state/WorkspaceExperienceContext.js";

export default function RoutedSummary() {
  const props = useWorkspaceExperience().summaryProps;
  return props.summary.version === "1.0" ? (
    <AISummaryPage {...props} />
  ) : (
    <SummaryV2Page {...props} />
  );
}
