import { Josefin_Sans, Lato } from "next/font/google";
import LoginArt from "./login-art";

// The frame for signed-out screens (sign in, set password): the animated panel on the left, the form on the right.
// Josefin Sans is the heading face, Lato Regular everything else.
const josefin = Josefin_Sans({ subsets: ["latin"], weight: ["600"], variable: "--f-josefin", display: "swap" });
const lato = Lato({ subsets: ["latin"], weight: ["400"], variable: "--f-lato", display: "swap" });

export default function LoginShell({ children }: { children: React.ReactNode }) {
  return (
    <div className={`login-root ${josefin.variable} ${lato.variable}`}>
      <div className="login-shell">
        <LoginArt />
        <main className="login-main">{children}</main>
      </div>
    </div>
  );
}
