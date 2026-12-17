import { Markdown } from "@/components/ui/markdown";
import { bestiarySummary, operationNotes, type BestiaryProfile } from "@/lib/monsters/profile";
import "./bestiary-profile.css";

export function BestiaryOperatingDetails({ profile }: { profile: BestiaryProfile | undefined }) {
  const notes = operationNotes(profile);
  if (!notes.length) return <p className="sw-bestiary-identity">{bestiarySummary(profile)}</p>;
  return <details className="sw-bestiary-operation">
    <summary>{bestiarySummary(profile)}</summary>
    <div className="sw-bestiary-notes">
      {notes.map((line, index) => <Markdown key={index}>{line}</Markdown>)}
    </div>
  </details>;
}
