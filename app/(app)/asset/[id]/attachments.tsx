import { Icon } from "@/components/icons";
import { formatBytes } from "@/lib/format";
import type { Comment } from "./types";

// Files posted with a comment: images show as thumbnails, everything else as a download chip.
export default function AttachmentList({ files }: { files: Comment["files"] }) {
  if (!files?.length) return null;
  return (
    <div className="attach-list" onClick={(e) => e.stopPropagation()}>
      {files.map((f) => f.image ? (
        <a key={f.id} href={`/api/attachments/${f.id}`} target="_blank" rel="noopener noreferrer" className="cthumb" title={f.name}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/attachments/${f.id}`} alt={f.name} loading="lazy" />
        </a>
      ) : (
        <a key={f.id} href={`/api/attachments/${f.id}?download=1`} className="achip" title={f.name} download={f.name}>
          <Icon name="file" size={14} /><span className="an">{f.name}</span><span className="badge">{formatBytes(f.size)}</span>
        </a>
      ))}
    </div>
  );
}
