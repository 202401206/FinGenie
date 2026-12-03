import { useToast } from "../../hooks/useToast.js";
import { UploadDocumentScreen } from "../upload/UploadDocumentScreen.jsx";
import { demoDocuments } from "./demoDocuments.js";

export default function DemoUploadPage({
  privacy,
  onOpenDocument,
  onOpenLibrary,
  onComplete,
}) {
  const notify = useToast();
  return (
    <UploadDocumentScreen
      demo
      privacy={privacy}
      onSubmit={({ documentType }) => {
        const sample = documentType === "balance_sheet" ? "balance" : "bank";
        notify("Synthetic upload complete. Opened the built-in sample.");
        onComplete(sample);
      }}
      recent={
        <section
          className="upload-recent-documents"
          aria-label="Recent documents"
        >
          <div className="upload-section-heading">
            <h2>Sample documents</h2>
          </div>
          <ul>
            {Object.entries(demoDocuments).map(([id, sample]) => (
              <li key={id}>
                <button
                  type="button"
                  className="fg-upload-text-button"
                  onClick={() => onOpenDocument(id)}
                >
                  {sample.name}
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="fg-upload-text-button"
            onClick={onOpenLibrary}
          >
            View document library
          </button>
        </section>
      }
    />
  );
}
