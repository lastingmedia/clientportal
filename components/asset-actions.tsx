"use client";
import Link from "next/link";
import { useState } from "react";
import { Icon } from "./icons";
import ShareDialog from "./share-dialog";

// "1 of 4" paging through the folder, and the Share button, in the top bar of the asset page.
export default function AssetActions({ assetId, assetName, position, owner }: { assetId: string; assetName: string; position: { index: number; total: number; prev: string | null; next: string | null }; owner: boolean }) {
  const [share, setShare] = useState(false);
  return (
    <>
      {position.total > 1 && (
        <div className="seg" role="group" aria-label="Previous and next asset" style={{ alignItems: "center" }}>
          {position.prev ? <Link href={`/asset/${position.prev}`} className="icon-btn" aria-label="Previous asset"><Icon name="chevron-left" size={17} /></Link> : <span className="icon-btn" style={{ opacity: 0.35 }}><Icon name="chevron-left" size={17} /></span>}
          <span className="badge" style={{ padding: "0 8px", color: "var(--text)" }}>{position.index} of {position.total}</span>
          {position.next ? <Link href={`/asset/${position.next}`} className="icon-btn" aria-label="Next asset"><Icon name="chevron-right" size={17} /></Link> : <span className="icon-btn" style={{ opacity: 0.35 }}><Icon name="chevron-right" size={17} /></span>}
        </div>
      )}
      {owner && <button className="primary btn-ico" onClick={() => setShare(true)}><Icon name="share" size={16} />Share</button>}
      {share && <ShareDialog title={`Share “${assetName}”`} source={{ asset: assetId }} defaultName={`${assetName} review`} scopes={[{ label: "This asset", ids: [assetId] }]} onClose={() => setShare(false)} />}
    </>
  );
}
