// The sign-in page's left panel: a looping, monochrome animation of what the portal does (review, book, report).
// Pure CSS keyframes in globals.css (.lx). Motion is switched off for people who ask for reduced motion.
export default function LoginArt() {
  return (
    <div className="lx">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="lx-logo" src="/brand/lasting-media-sm.png" alt="Lasting Media" />
      <div className="lx-center">
        <div className="lx-title">
          <h1>Client Portal</h1>
          <p>Reports | Approvals | Studio Bookings</p>
        </div>
      <svg className="lx-scene" viewBox="0 0 480 360" role="img" aria-label="Animation: a file is reviewed with comments, a studio session is booked, and the work is approved">
        {/* 1. review: a frame with comment pins and a playhead */}
        <g className="lx-s lx-s1">
          <rect x="40" y="36" width="400" height="232" rx="14" fill="#16161a" stroke="#3a3a40" />
          <circle cx="150" cy="116" r="26" fill="#f2f2f4" opacity="0.9" />
          <polyline points="62,246 170,170 252,220 330,150 420,246" fill="none" stroke="#f2f2f4" strokeWidth="2" opacity="0.7" />
          <line x1="40" y1="306" x2="440" y2="306" stroke="#3a3a40" strokeWidth="2" />
          <rect className="lx-play" x="40" y="292" width="3" height="28" fill="#f2f2f4" />
          <g className="lx-pin lx-pin1"><circle cx="128" cy="86" r="11" fill="#f2f2f4" /><text x="128" y="90" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0b0b0c">1</text></g>
          <g className="lx-pin lx-pin2"><circle cx="322" cy="112" r="11" fill="#f2f2f4" /><text x="322" y="116" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0b0b0c">2</text></g>
          <g className="lx-pin lx-pin3"><circle cx="372" cy="200" r="11" fill="#f2f2f4" /><text x="372" y="204" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0b0b0c">3</text></g>
        </g>
        {/* 2. book: a week of studio days, one chosen, a session chip */}
        <g className="lx-s lx-s2">
          {Array.from({ length: 28 }, (_, i) => {
            const col = i % 7, row = Math.floor(i / 7);
            const sel = col === 3 && row === 2;
            return <rect key={i} x={40 + col * 56} y={40 + row * 50} width="44" height="40" rx="9" fill={sel ? "#f2f2f4" : "#16161a"} stroke="#2e2e33" className={sel ? "lx-sel" : undefined} />;
          })}
          <g className="lx-chip">
            <rect x="40" y="262" width="184" height="40" rx="10" fill="#f2f2f4" />
            <text x="56" y="287" fontSize="14" fontWeight="600" fill="#0b0b0c">Studio A · 2 hours</text>
          </g>
        </g>
        {/* 3. report and approve: bars grow, then an approval badge is ticked */}
        <g className="lx-s lx-s3">
          {[90, 130, 110, 170, 150, 200].map((h, i) => (
            <rect key={i} className="lx-bar" x={70 + i * 58} y={300 - h} width="36" height={h} rx="6" fill={i === 5 ? "#f2f2f4" : "#4a4a52"} />
          ))}
          <g className="lx-badge">
            <rect x="290" y="40" width="150" height="44" rx="12" fill="#f2f2f4" />
            <text x="312" y="68" fontSize="15" fontWeight="600" fill="#0b0b0c">Approved</text>
            <path className="lx-check" d="M390 54 L396 60 L408 46" fill="none" stroke="#0b0b0c" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        </g>
      </svg>
      </div>
    </div>
  );
}
