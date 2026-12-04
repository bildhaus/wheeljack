// Review dialog for an agent's proposed writes to the project's Plan documents.
import { useMemo, useState } from "react";
import Markdown from "react-markdown";
import { AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "./components/ui/alert-dialog";
import { FileCode2 } from "./SargamIcon";
import type { ProjectDocumentKind, ProjectDocumentWrite, ProjectDocumentWritePreview } from "./types";

export function projectDocumentName(kind: ProjectDocumentKind): string {
  return `${kind.toUpperCase()}.md`;
}

export interface PendingDocumentWrite {
  title: string;
  projectPath: string;
  writes: ProjectDocumentWrite[];
  preview: ProjectDocumentWritePreview;
}

export type ProjectDocumentDiffLine = {
  kind: "added" | "removed" | "context" | "hunk";
  content: string;
  oldLine?: number;
  newLine?: number;
};

export type ProjectDocumentDiffFile = {
  name: string;
  additions: number;
  deletions: number;
  lines: ProjectDocumentDiffLine[];
};

export function parseProjectDocumentDiff(diff: string): ProjectDocumentDiffFile[] {
  const files: ProjectDocumentDiffFile[] = [];
  let current: ProjectDocumentDiffFile | undefined;
  let oldLine = 0;
  let newLine = 0;
  const finish = () => {
    if (current) files.push(current);
  };
  for (const line of diff.replaceAll("\r\n", "\n").split("\n")) {
    if (line.startsWith("--- a/")) {
      finish();
      current = { name: line.slice(6), additions: 0, deletions: 0, lines: [] };
      oldLine = 0;
      newLine = 0;
      continue;
    }
    if (!current || line.startsWith("+++ b/")) continue;
    if (line.startsWith("@@")) {
      const range = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)/);
      oldLine = Number(range?.[1] ?? 1) - 1;
      newLine = Number(range?.[2] ?? 1) - 1;
      if (line !== "@@ full file @@") current.lines.push({ kind: "hunk", content: line });
      continue;
    }
    if (line.startsWith("+")) {
      newLine += 1;
      current.additions += 1;
      current.lines.push({ kind: "added", content: line.slice(1), newLine });
    } else if (line.startsWith("-")) {
      oldLine += 1;
      current.deletions += 1;
      current.lines.push({ kind: "removed", content: line.slice(1), oldLine });
    } else if (line.startsWith(" ")) {
      oldLine += 1;
      newLine += 1;
      current.lines.push({ kind: "context", content: line.slice(1), oldLine, newLine });
    }
  }
  finish();
  return files;
}

export function ProjectDocumentReviewDialog({ pending, onApprove }: { pending: PendingDocumentWrite; onApprove: () => void }) {
  const files = useMemo(() => parseProjectDocumentDiff(pending.preview.diff), [pending.preview.diff]);
  const [selectedName, setSelectedName] = useState(files[0]?.name ?? "");
  const [view, setView] = useState<"changes" | "preview">("changes");
  const selected = files.find((file) => file.name === selectedName) ?? files[0];
  const selectedWrite = pending.writes.find((write) => projectDocumentName(write.kind) === selected?.name);
  const additions = files.reduce((total, file) => total + file.additions, 0);
  const deletions = files.reduce((total, file) => total + file.deletions, 0);
  const fileCount = files.length || pending.writes.length;

  return <AlertDialogContent className="wj-dialog wj-document-review">
    <AlertDialogHeader className="wj-document-review-header">
      <AlertDialogTitle>{pending.title}</AlertDialogTitle>
      <AlertDialogDescription>Inspect the proposed project documents. Nothing is written until you accept these changes.</AlertDialogDescription>
    </AlertDialogHeader>
    <div className="wj-document-review-summary">
      <span>{fileCount} {fileCount === 1 ? "file" : "files"}</span>
      <span className="wj-diff-additions">+{additions}</span>
      <span className="wj-diff-deletions">-{deletions}</span>
      <code title={pending.projectPath}>{pending.projectPath}</code>
    </div>
    <div className="wj-document-review-body">
      <nav className="wj-document-review-files" aria-label="Changed files">
        {files.map((file) => {
          const write = pending.writes.find((candidate) => projectDocumentName(candidate.kind) === file.name);
          return <button
            key={file.name}
            type="button"
            data-active={file === selected || undefined}
            aria-pressed={file === selected}
            onClick={() => setSelectedName(file.name)}
          >
            <FileCode2 />
            <span><strong>{file.name}</strong><small>{write?.expectedRevision === "missing" ? "New file" : "Modified"}</small></span>
            <span className="wj-document-file-stats"><b>+{file.additions}</b>{file.deletions > 0 && <i>-{file.deletions}</i>}</span>
          </button>;
        })}
      </nav>
      <section className="wj-document-review-content" aria-label={selected ? `Review ${selected.name}` : "Document changes"}>
        <header className="wj-document-review-toolbar">
          <div><strong>{selected?.name ?? "Changes"}</strong><span>{selectedWrite?.expectedRevision === "missing" ? "New project document" : "Existing document"}</span></div>
          <div className="wj-document-view-toggle" role="group" aria-label="Review view">
            <button type="button" aria-pressed={view === "changes"} onClick={() => setView("changes")}>Changes</button>
            <button type="button" aria-pressed={view === "preview"} disabled={!selectedWrite} onClick={() => setView("preview")}>Rendered</button>
          </div>
        </header>
        {view === "changes" ? <div className="wj-document-diff" tabIndex={0}>
          {selected?.lines.map((line, index) => <div className="wj-document-diff-line" data-kind={line.kind} key={index}>
            <span aria-hidden="true">{line.oldLine}</span>
            <span aria-hidden="true">{line.newLine}</span>
            <code><b aria-hidden="true">{line.kind === "added" ? "+" : line.kind === "removed" ? "-" : " "}</b>{line.content || " "}</code>
          </div>)}
          {!selected?.lines.length && <div className="wj-document-diff-empty">No textual changes.</div>}
        </div> : <div className="wj-document-rendered agent-prose" tabIndex={0}>
          <Markdown>{selectedWrite?.content ?? ""}</Markdown>
        </div>}
      </section>
    </div>
    <AlertDialogFooter className="wj-document-review-footer">
      <span>Writes only the reviewed project-root documents.</span>
      <AlertDialogCancel>Cancel</AlertDialogCancel>
      <AlertDialogAction onClick={onApprove}>Accept &amp; write {fileCount === 1 ? "file" : `${fileCount} files`}</AlertDialogAction>
    </AlertDialogFooter>
  </AlertDialogContent>;
}
