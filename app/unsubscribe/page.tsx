import UnsubscribeButton from "./button";

export default async function Unsubscribe({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <div className="wrap" style={{ maxWidth: 420 }}>
      <h1>Unsubscribe</h1>
      {token ? <UnsubscribeButton token={token} /> : <p>This link is missing its token.</p>}
    </div>
  );
}
