import { useLocation, useNavigate } from "react-router-dom";
import { AssistantPage } from "../../features/assistant/AssistantPage.jsx";
import { useWorkspaceExperience } from "../../state/WorkspaceExperienceContext.js";

export default function RoutedAssistant() {
  const x = useWorkspaceExperience();
  const location = useLocation();
  const navigate = useNavigate();
  const prompt = location.state?.summaryQuestion;
  const summaryQuestion =
    prompt?.documentId === x.metadata?.id &&
    typeof prompt?.question === "string"
      ? prompt.question
      : null;
  return (
    <AssistantPage
      conversation={x.conversation}
      version={x.assistantVersion}
      summaryQuestion={summaryQuestion}
      onSummaryQuestionUsed={() =>
        navigate(location.pathname + location.search, {
          replace: true,
          state: null,
          preventScrollReset: true,
        })
      }
      workspaceId={x.owned.workspaceId}
      document={x.metadata}
      documentType={x.owned.workspace?.document_type}
      loading={x.owned.status === "loading"}
      documentError={x.owned.error}
      token={x.auth.session?.access_token}
      demo={false}
      onRetryDocument={x.owned.refreshWorkspace}
      onChooseDocument={() => x.onNavigate("documents")}
    />
  );
}
